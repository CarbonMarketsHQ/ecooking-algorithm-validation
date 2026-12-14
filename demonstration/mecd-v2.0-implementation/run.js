#!/usr/bin/env node
'use strict';
// run.js: runs the MECD v2.0 test vectors against the calculation blocks of the open-source
// MECD v2.0 Guardian policy (source key MECD-2.0-IMPL), extracted at a pinned commit.
//
// Usage, from the package root:
//
//     node demonstration/mecd-v2.0-implementation/run.js
//
// No network access and no npm packages. Reading the YAML vectors needs python3 with PyYAML
// (the same requirement as build/check_vectors.py). The run writes results.json and
// results.md next to this file. Output is deterministic: a rerun on the same inputs gives
// identical files.
//
// What it does:
//   1. Checks the extracted blocks in extracted/ against the hashes in extracted/MANIFEST.json.
//   2. Reads every vector in vectors/.
//   3. For each case, asks mapping.js how to put it to the implementation. A case the
//      implementation cannot express is recorded as such and not run. Otherwise it builds the
//      input document, runs the block in Node exactly as the policy's own
//      test-fixtures/run-fixture.js does (new Function(documents, sources, done, debug)),
//      reads back the outputs that correspond to the expected keys and compares them with
//      the vector's tolerance.
//   4. Writes results.json (one record per case) and results.md.
//
// Expected outputs come only from the vectors. Nothing the implementation returns is ever
// written back into a vector or used as an expected value.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const mapping = require('./mapping.js');
const report = require('./report.js');

const HERE = __dirname;
const ROOT = path.resolve(HERE, '..', '..');
const EXTRACTED = path.join(HERE, 'extracted');
const COMMAND = 'node demonstration/mecd-v2.0-implementation/run.js';

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function clone(x) {
  return x === undefined ? undefined : JSON.parse(JSON.stringify(x));
}

// ---------------------------------------------------------------------------
// 1. Implementation
// ---------------------------------------------------------------------------

const manifest = JSON.parse(fs.readFileSync(path.join(EXTRACTED, 'MANIFEST.json'), 'utf8'));
const BLOCKS = {};
for (const [file, meta] of Object.entries(manifest.extracted)) {
  const buf = fs.readFileSync(path.join(EXTRACTED, file));
  const digest = sha256(buf);
  if (digest !== meta.sha256) {
    console.error(`extracted/${file}: sha256 ${digest} does not match the manifest (${meta.sha256}). Rerun extract.py.`);
    process.exit(1);
  }
  BLOCKS[meta.tag] = buf.toString('utf8');
}

// ---------------------------------------------------------------------------
// 2. Vectors
// ---------------------------------------------------------------------------

const VECTOR_DIR = path.join(ROOT, 'vectors');
const vectorFiles = fs.readdirSync(VECTOR_DIR).filter((f) => f.endsWith('.yaml')).sort();
const PY_YAML_TO_JSON = [
  'import json, sys, yaml',
  'out = {}',
  'for p in sys.argv[1:]:',
  '    with open(p, encoding="utf-8") as f:',
  '        out[p] = yaml.safe_load(f)',
  'json.dump(out, sys.stdout, default=str)',
].join('\n');
let loaded;
try {
  loaded = JSON.parse(execFileSync('python3', ['-c', PY_YAML_TO_JSON, ...vectorFiles.map((f) => path.join(VECTOR_DIR, f))], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  }));
} catch (err) {
  console.error('Could not read the vectors with python3 and PyYAML: ' + err.message);
  process.exit(1);
}
const VECTORS = {};
const vectorMeta = [];
for (const f of vectorFiles) {
  const full = path.join(VECTOR_DIR, f);
  const v = loaded[full];
  VECTORS[v.id] = v;
  vectorMeta.push({ id: v.id, version: v.version, file: 'vectors/' + f, sha256: sha256(fs.readFileSync(full)) });
}

// ---------------------------------------------------------------------------
// 3. Running a block
// ---------------------------------------------------------------------------

function runBlock(tag, documents, sources) {
  const src = BLOCKS[tag];
  if (!src) throw new Error('no extracted block ' + tag);
  const log = [];
  let result;
  let called = false;
  // Same calling convention as the policy's test-fixtures/run-fixture.js.
  const fn = new Function('documents', 'sources', 'done', 'debug', src + '\n');
  try {
    fn(clone(documents), clone(sources), (r) => { result = r; called = true; }, (m) => log.push(String(m)));
  } catch (err) {
    return { error: err.message, log };
  }
  if (!called) return { error: 'done() was not called', log };
  return { result, log };
}

// ---------------------------------------------------------------------------
// 4. Reading and comparing
// ---------------------------------------------------------------------------

function caseSection(method) {
  return method === 'method_1_wbt' ? 'case1' : 'case2';
}

function getPath(obj, dotted) {
  return dotted.split('.').reduce((o, k) => (o === undefined || o === null ? undefined : o[k]), obj);
}

function readKey(spec, result, method) {
  const values = [];
  for (const p of spec.from) {
    const resolved = p.replace('{case}', caseSection(method));
    const raw = getPath(result, resolved);
    if (raw === undefined) continue;
    values.push({ field: resolved, raw, value: spec.convert ? spec.convert(raw) : raw });
  }
  return values;
}

function flatten(obj, prefix = '') {
  const out = [];
  for (const [k, val] of Object.entries(obj)) {
    const key = prefix ? prefix + '.' + k : k;
    if (val !== null && typeof val === 'object' && !Array.isArray(val)) out.push(...flatten(val, key));
    else out.push([key, val]);
  }
  return out;
}

function unflatten(pairs) {
  const out = {};
  for (const [key, val] of pairs) {
    const parts = key.split('.');
    let o = out;
    for (let i = 0; i < parts.length - 1; i++) o = o[parts[i]] = o[parts[i]] || {};
    o[parts[parts.length - 1]] = val;
  }
  return out;
}

// Floating-point noise allowance added to the vector's absolute tolerance.
const FLOAT_EPS = 1e-12;

function compare(expected, actual, tol) {
  if (typeof expected === 'number' && typeof actual === 'number') {
    const difference = Number((actual - expected).toPrecision(12));
    return { match: Math.abs(actual - expected) <= tol + FLOAT_EPS, difference };
  }
  if (typeof expected === 'number' || typeof actual === 'number') {
    return { match: false, difference: null };
  }
  return { match: JSON.stringify(expected) === JSON.stringify(actual), difference: null };
}

function round12(x) {
  return typeof x === 'number' ? Number(x.toPrecision(12)) : x;
}

// Compare every listed field of a key; the key matches only if all of them do.
function compareKey(values, expected, tol) {
  const fields = values.map((x) => {
    const c = compare(expected, x.value, tol);
    return { field: x.field, raw: round12(x.raw), value: round12(x.value), match: c.match, difference: c.difference };
  });
  const first = fields[0];
  const allMatch = fields.every((f) => f.match);
  // Report the first mismatching field's value as the key's actual value.
  const shown = fields.find((f) => !f.match) || first;
  return { match: allMatch, actual: shown.value, difference: shown.difference, fields };
}

// ---------------------------------------------------------------------------
// 5. Cases
// ---------------------------------------------------------------------------

function documentsFor(plan) {
  return plan.documents || [{ document: { credentialSubject: [plan.document] } }];
}

function perDeviceAllZeroGap(doc) {
  const e = doc && doc.project_emission_electricity;
  const rows = e && e.EGp_d_y && e.EGp_d_y.field0;
  return Array.isArray(rows) && rows.every((r) => !r.gap_pct);
}

const records = [];

for (const v of Object.values(VECTORS).sort((a, b) => a.id.localeCompare(b.id))) {
  const tol = v.tolerance.absolute;
  for (const c of v.cases) {
    const spec = mapping.CASES[c.id];
    if (!spec) throw new Error('mapping.js has no entry for ' + c.id);
    const base = {
      case_id: c.id,
      vector: v.id,
      vector_version: v.version,
      layer: v.layer,
      description: c.description,
    };

    if (spec.expressible === false) {
      records.push(Object.assign(base, {
        status: 'not expressible',
        run: false,
        expected: c.expected,
        actual: null,
        difference: null,
        note: spec.reason,
      }));
      continue;
    }

    const ctx = { vectors: VECTORS };
    const plan = spec.build(v, c, ctx);
    const documents = documentsFor(plan);
    const sources = plan.sources || [];
    const run = runBlock(plan.block, documents, sources);
    const isMr = plan.block === 'prepare_monitoring_report';
    const outputs = plan.outputs || mapping.ER_OUTPUTS;
    const notReported = plan.notReported || (isMr ? mapping.MR_NOT_REPORTED : mapping.ER_NOT_REPORTED);
    const inputKeys = plan.inputKeys || {};
    const notes = [];
    if (plan.note) notes.push(plan.note);

    // Preconditions: constructed inputs must reproduce the vector's stated parameters.
    const preconditions = [];
    if (plan.preconditions && !run.error) {
      for (const [key, want] of Object.entries(plan.preconditions)) {
        const vals = readKey(outputs[key], run.result, plan.method);
        const cmp = vals.length ? compareKey(vals, want, tol) : { match: false, actual: null, difference: null };
        preconditions.push({ key, required: want, implementation: cmp.actual, match: cmp.match });
      }
    }
    const preconditionsMet = preconditions.every((p) => p.match);

    // Expected keys.
    const keys = [];
    if ('error' in c.expected) {
      const raised = !!run.error;
      keys.push({
        key: 'error',
        expected: c.expected.error,
        actual: raised ? run.error : 'no error raised',
        difference: null,
        outcome: raised ? 'match' : 'mismatch',
        implementation_fields: [],
      });
    }
    if (run.error && !('error' in c.expected)) {
      notes.push('The block raised an error: ' + run.error);
    }
    for (const [key, want] of flatten(c.expected)) {
      if (key === 'error') continue;
      if (inputKeys[key]) {
        keys.push({ key, expected: want, actual: null, difference: null, outcome: 'input', reason: inputKeys[key] });
        continue;
      }
      if (outputs[key]) {
        if (run.error) {
          keys.push({ key, expected: want, actual: null, difference: null, outcome: 'mismatch', reason: 'block raised an error' });
          continue;
        }
        const vals = readKey(outputs[key], run.result, plan.method);
        if (!vals.length) {
          keys.push({ key, expected: want, actual: null, difference: null, outcome: 'not reported', reason: 'the output field is absent from the block’s result' });
          continue;
        }
        const cmp = compareKey(vals, want, tol);
        keys.push({
          key, expected: want, actual: cmp.actual, difference: cmp.difference,
          outcome: cmp.match ? 'match' : 'mismatch',
          implementation_fields: cmp.fields,
        });
        continue;
      }
      if (notReported[key]) {
        keys.push({ key, expected: want, actual: null, difference: null, outcome: 'not reported', reason: notReported[key] });
        continue;
      }
      throw new Error(`mapping.js gives no correspondence for key ${key} of ${c.id}`);
    }

    // Outputs that are not expected keys but are read for the error case and detects.
    const readAny = (key) => {
      if (!outputs[key] || run.error) return undefined;
      const vals = readKey(outputs[key], run.result, plan.method);
      return vals.length ? vals : undefined;
    };
    if ('error' in c.expected && !run.error) {
      for (const [key] of Object.entries(outputs)) {
        // Record what the block computed instead of rejecting the input.
        if (c.detects && c.detects.some((d) => key in d.output)) {
          const vals = readAny(key);
          if (vals) notes.push(`Instead of rejecting the input, the block returned ${key} = ${round12(vals[0].value)}.`);
        }
      }
    }

    // Detects: a known wrong output matches when every key it names that the block reports
    // equals the block's value, and at least one of those keys differs from the expected value.
    const detectsMatched = [];
    for (const d of c.detects || []) {
      let compared = 0;
      let allMatch = true;
      let distinguishes = false;
      for (const [key, wrong] of flatten(d.output)) {
        const vals = readAny(key);
        if (!vals) continue;
        compared += 1;
        if (!compareKey(vals, wrong, tol).match) allMatch = false;
        const exp = c.expected[key];
        if (exp === undefined || !compare(exp, wrong, tol).match) distinguishes = true;
      }
      if (compared && allMatch && distinguishes) detectsMatched.push(d.error);
    }

    // Extra outputs read for the notes.
    const extraOutputs = {};
    for (const p of spec.extraReads || []) {
      extraOutputs[p] = run.error ? null : round12(getPath(run.result, p));
    }

    // Diagnostics: variants that show behaviour behind a result. They never set the status.
    const diagnostics = [];
    for (const d of spec.diagnostics || []) {
      const dp = d.build(v, c, ctx);
      const dr = runBlock(dp.block, documentsFor(dp), dp.sources || []);
      const out = {};
      for (const p of d.read) out[p] = dr.error ? null : round12(getPath(dr.result, p.replace('{case}', caseSection(dp.method))));
      const matched = [];
      for (const det of c.detects || []) {
        let compared = 0;
        let ok = true;
        for (const [key, wrong] of flatten(det.output)) {
          if (!outputs[key] || dr.error) continue;
          const vals = readKey(outputs[key], dr.result, dp.method);
          if (!vals.length) continue;
          compared += 1;
          if (!compareKey(vals, wrong, tol).match) ok = false;
        }
        if (compared && ok) matched.push(det.error);
      }
      diagnostics.push({ id: d.id, description: d.description, error: dr.error || null, outputs: out, detects_matched: matched, input_document: dp.document || documentsFor(dp) });
    }

    // Schema-form check: per-device input with no gaps, rerun with EGp_d_y as one number (the
    // form the published ER schema declares). The compared values should not change.
    let schemaFormCheck = null;
    if (plan.document && perDeviceAllZeroGap(plan.document) && plan.method === 'method_2_cct' && !run.error) {
      const scalarDoc = clone(plan.document);
      scalarDoc.project_emission_electricity.EGp_d_y = scalarDoc.project_emission_electricity.EGp_d_y.field0
        .reduce((s, r) => s + r.eg_p_d_y, 0);
      const sr = runBlock(plan.block, [{ document: { credentialSubject: [scalarDoc] } }], []);
      let agrees = !sr.error;
      if (agrees) {
        for (const k of keys.filter((x) => x.implementation_fields)) {
          for (const f of k.implementation_fields) {
            const conv = outputs[k.key].convert;
            const raw = getPath(sr.result, f.field);
            const val = raw === undefined ? undefined : (conv ? conv(raw) : raw);
            if (!compare(f.value, round12(val), 1e-9).match) agrees = false;
          }
        }
      }
      schemaFormCheck = { description: 'Rerun with EGp_d_y entered as one number, the published schema form', compared_values_unchanged: agrees };
    }

    const compared = keys.filter((k) => k.outcome === 'match' || k.outcome === 'mismatch');
    const anyMismatch = compared.some((k) => k.outcome === 'mismatch');
    let status;
    if (!preconditionsMet) {
      status = 'not expressible';
      notes.push('The constructed inputs did not reproduce the vector’s parameters, so the case was not compared.');
    } else if (anyMismatch) status = 'fail';
    else if (compared.length === keys.length) status = 'pass';
    else status = 'not expressible';

    const unreported = keys.filter((k) => k.outcome === 'not reported' || k.outcome === 'input');
    if (status === 'not expressible' && preconditionsMet) {
      notes.push(`Run on ${compared.length} of ${keys.length} expected keys, all of which matched. The other keys have no output in the implementation: ${unreported.map((k) => k.key).join(', ')}.`);
    } else if (unreported.length) {
      notes.push(`Compared ${compared.length} of ${keys.length} expected keys. Not reported by the implementation: ${unreported.map((k) => k.key).join(', ')}.`);
    }
    if (schemaFormCheck && !schemaFormCheck.compared_values_unchanged) {
      notes.push('Entering EGp_d_y as one number changed a compared value.');
    }

    const actualPairs = keys.map((k) => [k.key, k.actual]);
    const diffPairs = keys.map((k) => [k.key, k.difference]);
    records.push(Object.assign(base, {
      status,
      run: true,
      block: plan.block,
      method: plan.method || null,
      expected: c.expected,
      actual: unflatten(actualPairs),
      difference: unflatten(diffPairs),
      note: notes.join(' '),
      keys,
      keys_compared: compared.length,
      keys_expected: keys.length,
      detects_matched: detectsMatched,
      preconditions: preconditions.length ? preconditions : undefined,
      extra_outputs: Object.keys(extraOutputs).length ? extraOutputs : undefined,
      diagnostics: diagnostics.length ? diagnostics : undefined,
      schema_form_check: schemaFormCheck || undefined,
      input_document: plan.document || documents,
      input_sources: plan.sources || undefined,
    }));
  }
}

// ---------------------------------------------------------------------------
// 6. Output
// ---------------------------------------------------------------------------

const summary = {
  cases: records.length,
  pass: records.filter((r) => r.status === 'pass').length,
  fail: records.filter((r) => r.status === 'fail').length,
  not_expressible: records.filter((r) => r.status === 'not expressible').length,
  not_expressible_run_on_some_keys: records.filter((r) => r.status === 'not expressible' && r.run).length,
  not_expressible_not_run: records.filter((r) => r.status === 'not expressible' && !r.run).length,
};

const output = {
  description: 'Test vectors for MECD v2.0 run against the open-source MECD v2.0 Guardian policy. A demonstration, not a validation: CMHQ wrote the implementation. Expected outputs come from the vectors only.',
  command: COMMAND,
  status_rules: {
    pass: 'The case was run and every expected key was read back from the implementation and matched within the vector’s tolerance.',
    fail: 'The case was run and at least one expected key that the implementation reports differs beyond the tolerance, or an expected rejection did not happen.',
    'not expressible': 'Either the case could not be put to the implementation (a declaration or input it needs has no counterpart, or the harness would have to perform the step the case tests), or the case was run and every compared key matched but some expected keys have no output in the implementation.',
  },
  implementation: {
    source_key: 'MECD-2.0-IMPL',
    repository: manifest.repository,
    branch: manifest.branch,
    commit: manifest.commit,
    commit_date: manifest.commit_date,
    policy_file: manifest.policy_file,
    policy_file_sha256: manifest.policy_file_sha256,
    blocks: Object.fromEntries(Object.entries(manifest.extracted).map(([f, m]) => [m.tag, { file: 'extracted/' + f, sha256: m.sha256 }])),
  },
  vectors: vectorMeta,
  summary,
  records,
};

fs.writeFileSync(path.join(HERE, 'results.json'), JSON.stringify(output, null, 2) + '\n');
fs.writeFileSync(path.join(HERE, 'results.md'), report.render(output, VECTORS));

console.log(`${summary.cases} cases: ${summary.pass} pass, ${summary.fail} fail, ${summary.not_expressible} not expressible (${summary.not_expressible_not_run} not run, ${summary.not_expressible_run_on_some_keys} run on some keys).`);
for (const r of records) {
  const extra = r.run ? ` [${r.keys_compared}/${r.keys_expected} keys]` : '';
  console.log(`${r.case_id.padEnd(7)} ${r.status}${extra}${r.detects_matched && r.detects_matched.length ? ' detects: ' + r.detects_matched.join('; ') : ''}`);
}
const warnings = report.warnings ? report.warnings(output) : [];
for (const w of warnings) console.log('WARNING: ' + w);
