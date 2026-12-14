'use strict';
// report.js: renders results.md from the run's results.
//
// The table and all figures come from the results. The paragraphs that explain a failure, and
// the short note for each row, were written after reading the block's code and the run's
// output. Each is tied to the status it explains: if a rerun gives a different status, the
// text is not printed as if it still applied, and run.js prints a warning.

// [expected status, short note for the table]
const SHORT = {
  'L1-01a': ['not expressible', 'No ceiling input; no hourly readings reach the policy'],
  'L1-01b': ['not expressible', 'No ceiling input; no hourly readings reach the policy'],
  'L1-01c': ['not expressible', 'No daily ceiling or flagged-day input'],
  'L1-01d': ['not expressible', 'No investigation threshold; no flagged readings counted'],
  'L1-01e': ['not expressible', 'No investigation threshold; no flagged readings counted'],
  'L1-02a': ['not expressible', 'Policy counts no days; gap share arrives computed'],
  'L1-02b': ['not expressible', 'Policy counts no days; no option to leave a gap unfilled'],
  'L1-03a': ['fail', 'Monitoring-report block adds the repeated row'],
  'L1-03b': ['fail', 'Monitoring-report block adds both conflicting values'],
  'L1-04a': ['not expressible', 'No registration date in the device rows'],
  'L1-05a': ['fail', 'Gap fill replaces the device total with a fleet value'],
  'L1-05b': ['not expressible', 'No option to leave a gap unfilled'],
  'L1-05c': ['not expressible', 'Exclusion at exactly 50% matched; day counts are upstream'],
  'L1-05d': ['not expressible', 'Exclusion at 51% matched; day counts are upstream'],
  'L1-06a': ['not expressible', 'Percentile method fixed in the block'],
  'L1-06b': ['not expressible', 'Percentile method fixed in the block'],
  'L1-06c': ['not expressible', 'Percentile method fixed in the block'],
  'L1-07a': ['not expressible', 'Start of possible data decided upstream'],
  'L1-07b': ['not expressible', 'Start of possible data decided upstream'],
  'L2-01a': ['pass', 'Matched'],
  'L2-01b': ['fail', 'Shares summing to 0.98 accepted and rescaled'],
  'L2-02a': ['not expressible', 'Values matched; no field for a parameter-set version'],
  'L2-03a': ['pass', 'Matched'],
  'L2-03b': ['pass', 'Matched'],
  'L2-03c': ['pass', 'Matched'],
  'L2-03d': ['pass', 'Matched; the 90/10 choice was entered by the harness'],
  'L2-04a': ['pass', 'Matched'],
  'L2-04b': ['pass', 'Matched'],
  'L2-05a': ['fail', 'BAU reported as BE_adj instead of BE_unc'],
  'L2-05b': ['fail', 'BAU reported as BE_adj instead of BE_unc'],
  'L2-05c': ['not expressible', 'Cap always applied when given'],
  'L2-05d': ['not expressible', 'No per-household cap'],
  'L2-06a': ['not expressible', 'No cohort or lifetime input'],
  'L2-06b': ['fail', 'Full embodied factor charged, not a fifth'],
  'L2-06c': ['not expressible', 'No cohort or lifetime input'],
  'L2-06d': ['not expressible', 'Embodied deduction matched; no devices-deducted output'],
  'L2-07a': ['not expressible', 'No scaling by period length'],
  'L2-07b': ['fail', 'Cap matched; embodied deduction 0, not 0.34'],
  'L2-08a': ['not expressible', 'No per-device or per-vintage output'],
  'L2-08b': ['not expressible', 'No per-device or per-vintage output'],
  'L2-09a': ['fail', 'BAU and embodied deduction differ'],
};

// One paragraph per failure.
const FAILURE = {
  'L1-03a': 'The monitoring-report block (prepare_monitoring_report) added all five rows it received for device D-0301 and reported 4.4 kWh, against the expected 3.3 kWh. It does not collapse an identical repeat of a device-day. The empty row added nothing only because the block reads an empty value as zero. The result matches the detects entry "Repeated rows summed". The block reports no day counts, collapsed records or exceptions, so those keys could not be compared. Its total goes into the monitoring report as total_usage; the emission-reduction block reads the total entered in the ER form instead (see the next section).',
  'L1-03b': 'With two different values for 2 January (0.8 and 2.6 kWh), the block added both and reported 5.9 kWh, against the expected 2.5 kWh, without raising an exception. The result matches the detects entry \"Conflicting values summed\". The block reports no day counts or exceptions, so those keys could not be compared.',
  'L1-05a': 'The device had 49% of its days missing and 77.0 kWh recorded. The block applied its 25th-percentile rule and credited 77.0 kWh, against the expected 126.0 kWh. Its rule does not add a value for each missing day from the device’s own records, as §14.4.3.1(a) describes. It sorts the positive period totals of all devices in the fleet, takes the k-th smallest, where k is the number of those devices divided by four and rounded down (at least one), and replaces the device’s whole total with it. With one device that value is the device’s own recorded total, so the 49 missing days added nothing. In a fleet the replacement would usually be another device’s period total, which can be larger or smaller than what the device itself recorded. The treatment (fill) and the inclusion of the device matched. The rule runs only on the per-device form of the input, which the published ER schema does not describe.',
  'L2-01b': 'The baseline shares sum to 0.98, and the vector expects the input to be rejected. The block accepted it and returned an EF_b,input of 67.1632653 tCO2e/TJ. It has no check on the shares. Its Method 2 factor divides by the total of the weights, so shares that sum to 0.98 are rescaled to sum to 1. That is not the detects entry "Shares used without a check" (65.82 tCO2e/TJ), which is what using the shares as given would produce. Because the block weights by daily fuel use × NCV and does not read prop_i_j (see L2-01a under Other observations), a check on prop_i_j alone would not constrain the factor either.',
  'L2-05a': 'Every baseline step up to the crediting baseline matched: back-calculated energy of 1.44 TJ, cap not binding, BE_unc of 144.0 tCO2e and BE_adj of 129.6 tCO2e. The block then reported BAU_y as 129.6 tCO2e, against the expected 144.0. MECD v2.0 Eq. 16 sets BAU_y equal to BE_unc,y, the baseline before the downward adjustment. The block treats BAU as an optional outside figure, which its documentation describes as an NDC forecast, and when none is entered it sets BAU to BE_adj,y. The crediting baseline is unaffected here, because BE_adj,y is the lower value either way. The reported BAU, though, understates the conservative scenario by the DAF deduction, and the difference that §7.7.1 requires the monitoring report to show (Δ_y, Eq. 18, 14.4 tCO2e here) would read as zero from the block’s outputs. The block has no output field for that difference or for the cap value. If an outside BAU figure below BE_adj,y were entered, the block would lower the crediting baseline to it, which Eqs. 16 and 17 never do.',
  'L2-05b': 'With the cap binding, the block capped back-calculated energy at 2.56 TJ, and every baseline value up to BE_y matched (BE_unc 256.0 tCO2e, BE_adj and BE_y 230.4 tCO2e). As in L2-05a, it reported BAU_y as 230.4 tCO2e, the downward-adjusted baseline, instead of BE_unc,y at 256.0 tCO2e. The block applies the cap in Method 2, which is the reading this case declares.',
  'L2-06b': 'For 500 durable devices disseminated in the monitoring year, the block deducted 8.5 tCO2e of embodied emissions, against the expected 1.7 tCO2e. It multiplies the devices disseminated in the period by the full 0.017 tCO2e, which is the upfront treatment §9.2.2.3(a) sets for devices with a technical lifetime under five years, and it has no input for lifetime. For durable devices, §9.2.2.3(b) and Eq. 28 spread the factor over five years from commissioning. Over a cohort’s five years the total deducted is the same, but each period’s figure is not: the first period carries five years of deduction and the next four carry none (see L2-07b and L2-09a). The block’s documentation describes this design as booking embodied emissions once, in the deployment year.',
  'L2-07b': 'The per-capita cap, applied in full as declared, matched: back-calculated energy of 0.864 TJ, cap not binding and BE_unc of 86.4 tCO2e. The embodied deduction was 0, against the expected 0.34 tCO2e. The cohort of 100 devices was commissioned on 1 June 2025, before the period, so the block’s input (devices disseminated in the period) is zero and it deducts nothing; under its design the whole 1.7 tCO2e falls in the 2025 period. Entering the cohort size instead gives 1.7 tCO2e. Neither is the 0.34 tCO2e that Eq. 28 requires for durable devices within five years of commissioning. The cap value has no output field.',
  'L2-09a': 'Twelve of the 16 expected keys were compared. Energy, back-calculated energy, BE_unc, BE_adj, BE_y, activity emissions and market leakage all matched. Two differences account for the rest. BAU_y was reported as 3.394535 tCO2e (BE_adj,y), against 3.7717056 tCO2e (BE_unc,y), as in L2-05a. The embodied deduction was 0, against 0.0136 tCO2e, as in L2-07b, because the four-device cohort was commissioned on 1 March 2025. Total leakage was therefore 0.0421507 tCO2e against 0.0557507, and emission reductions 2.0653843 tCO2e against 2.0517843, higher by the missing 0.0136 tCO2e. Neither detects entry matched. The block does not report EG_p,input,y in TJ, the cap value, the BAU difference or a whole number of credits. It reports er_y unrounded, and the number of credits created is taken from a field the VVB fills in on the verification report (verified_emission_reductions), so no block rounds er_y.',
};

const POSSIBLE_VECTOR_ERRORS = [];

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
function num(n) {
  return n >= 0 && n < 10 && Number.isInteger(n) ? WORDS[n] : String(n);
}

function cap(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function andList(items) {
  if (items.length <= 1) return items.join('');
  return items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1];
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function longDate(iso) {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

function oneDecimal(x) {
  return Number.isInteger(x) ? x.toFixed(1) : String(x);
}

function esc(s) {
  return String(s).replace(/\|/g, '\\|');
}

function statusOf(records, id) {
  const r = records.find((x) => x.case_id === id);
  return r && r.status;
}

function warnings(output) {
  const w = [];
  for (const r of output.records) {
    const s = SHORT[r.case_id];
    if (!s) w.push(`${r.case_id}: no table note written`);
    else if (s[0] !== r.status) w.push(`${r.case_id}: table note written for "${s[0]}", result is "${r.status}"`);
    if (r.status === 'fail' && !FAILURE[r.case_id]) w.push(`${r.case_id}: fails but has no failure paragraph`);
    if (r.status !== 'fail' && FAILURE[r.case_id]) w.push(`${r.case_id}: has a failure paragraph but did not fail`);
  }
  return w;
}

function diag(records, caseId, id) {
  const r = records.find((x) => x.case_id === caseId);
  return r && r.diagnostics && r.diagnostics.find((d) => d.id === id);
}

function render(output) {
  const { summary, records, implementation } = output;
  const L = [];
  const p = (s = '') => L.push(s);
  const short = implementation.commit.slice(0, 9);

  p('# MECD v2.0 implementation run against the test vectors');
  p();
  p('Command, from the package root:');
  p();
  p('```');
  p(output.command);
  p('```');
  p();
  p('The run needs Node and python3 with PyYAML, which reads the vectors. It makes no network call and installs nothing. It writes `results.json`, one record per case with the input document sent and every value read back, and this file. `extract.py` re-extracts the blocks from a local clone of the Guardian repository; the run itself does not need the clone.');
  p();
  p(`This is a demonstration, not a validation. CMHQ wrote the implementation under test, the open-source MECD v2.0 digital methodology, a policy for the Guardian workflow engine (source key MECD-2.0-IMPL), so no expected output was taken from it. Every expected value comes from the vectors. The run uses the policy as published on ${longDate(implementation.commit_date)} at commit ${short} of the upstream Guardian repository, branch ${implementation.branch}.`);
  p();
  p(`The policy’s calculations sit in custom-logic blocks, JavaScript functions stored inside the policy file. Two of the four are run. The emission-reduction block (pp_er_calcs) holds every methodology equation, the meter-error adjustment and the gap rule, and reads the emission-reduction (ER) document a developer submits. The monitoring-report block (prepare_monitoring_report) is the only block that reads device-level data, which it sums into the monitoring report. The other two only copy or route fields. The block code is in \`extracted/\`, with its hashes in \`extracted/MANIFEST.json\`, and the harness stops if a block has changed. The blocks run in Node with the calling convention of the policy’s own \`test-fixtures/run-fixture.js\`, so no Guardian instance is involved. How each case was put to the implementation is in \`mapping.js\`, with a comment for every field.`);
  p();
  p('## Results');
  p();
  const neRun = summary.not_expressible_run_on_some_keys;
  const neNot = summary.not_expressible_not_run;
  p(`Of ${summary.cases} cases, ${num(summary.pass)} passed, ${num(summary.fail)} failed and ${num(summary.not_expressible)} were not expressible. A pass means every expected key was read back from the implementation and matched within the vector’s tolerance. A fail means at least one key that the implementation reports was outside the tolerance, or an input the vector says must be rejected was accepted. Not expressible covers two situations: ${num(neNot)} cases could not be put to the implementation at all, because a declaration or input has no counterpart in it or because the harness would have had to perform the step the case tests, and ${num(neRun)} were run and matched on every key that could be compared, but some of their expected keys have no output in the implementation. The Keys column gives the number of keys compared out of the number expected. The Detects column names a known wrong output, listed in the vector, that the implementation reproduced.`);
  p();
  p('| Case | Result | Keys | Detects | Note |');
  p('| --- | --- | --- | --- | --- |');
  for (const r of records) {
    const s = SHORT[r.case_id];
    const note = s && s[0] === r.status ? s[1] : '(note not reviewed for this result)';
    const keys = r.run ? `${r.keys_compared} of ${r.keys_expected}` : 'not run';
    const det = r.detects_matched && r.detects_matched.length ? r.detects_matched.join('; ') : '';
    p(`| ${r.case_id} | ${r.status} | ${keys} | ${esc(det)} | ${esc(note)} |`);
  }
  p();

  // Causes of failure, grouped.
  const failing = records.filter((r) => r.status === 'fail').map((r) => r.case_id);
  p(`The ${num(failing.length)} failures have five causes. The monitoring-report block adds every device row it receives (L1-03a and L1-03b). The gap rule replaces a device’s total with a fleet value instead of filling its missing days (L1-05a). Baseline fuel shares are not checked (L2-01b). BAU_y is reported as the downward-adjusted baseline instead of BE_unc,y (L2-05a, L2-05b and L2-09a). Embodied emissions are charged in full when devices are disseminated, never as a fifth a year for durable devices (L2-06b, L2-07b and L2-09a). The passes cover the meter-error adjustment, including its 2.5% threshold and its exclusion from the baseline in Methods 1 and 2, the baseline emission factor for a valid fuel mix, and both market-leakage options.`);
  p();

  p('## Failures');
  p();
  for (const r of records.filter((x) => x.status === 'fail')) {
    const text = FAILURE[r.case_id] || `(No reviewed explanation. Keys that differ: ${r.keys.filter((k) => k.outcome === 'mismatch').map((k) => `${k.key} expected ${JSON.stringify(k.expected)}, got ${JSON.stringify(k.actual)}`).join('; ')}.)`;
    p(`${r.case_id}: ${text}`);
    p();
  }

  // Layer 1.
  const l1 = records.filter((r) => r.layer === 1);
  const l1NotRun = l1.filter((r) => !r.run).length;
  const l1Fail = l1.filter((r) => r.status === 'fail').map((r) => r.case_id);
  const l1Partial = l1.filter((r) => r.run && r.status === 'not expressible').map((r) => r.case_id);
  p('## What the policy receives for Layer 1');
  p();
  p('The Layer 1 vectors start from raw readings: hourly or daily records for one device, with gaps, zeros, repeats and readings before registration. That step happens almost entirely before the policy. Device data reaches the policy in two places, and neither carries raw telemetry.');
  p();
  p('The first is an external-data block that accepts documents in the policy’s Daily Usage schema: a list of rows, each with a device ID, a date window (date_from and date_to) and one energy value (eg_p_d_y). There are no hourly readings, no registration or commissioning date and no flags, and nothing in a row distinguishes a day without use from a day without data except whether a row exists. The monitoring-report block adds the energy values of every row, divides by 1,000, counts distinct device IDs and writes the result to the monitoring report as total_usage. It applies no check.');
  p();
  p('The second is the emission-reduction block, which reads project_emission_electricity.EGp_d_y. The published ER schema declares that field as a single number: the electricity used by all devices in the period, typed into the ER form. The code also accepts a per-device list in the same field, with each device’s energy and gap percentage, and applies the gap rule to it. The gap percentage arrives already computed, so the counting of possible and missing data that L1-02 and L1-07 test happens before the policy.');
  p();
  p('The two totals are not linked. The emission-reduction block does not read total_usage, and no block compares it with EGp_d_y, so reconciling the device data with the figure the calculation used is left to the verifier.');
  p();
  p(`Of the ${l1.length} Layer 1 cases, ${num(l1NotRun)} could not be put to the policy at all. ${andList(l1Fail)} ran and failed, and ${andList(l1Partial)} ran on the gap rule and matched on the three keys the block reports (treatment, credited energy and inclusion). For a VVB, this means the Layer 1 checks have to be tested on the developer’s data pipeline, which produces the device totals, and not on the policy.`);
  p();

  // Other observations from diagnostics.
  p('## Other observations');
  p();
  p('These come from extra runs recorded under `diagnostics` in `results.json`. They do not change any result.');
  p();
  const dProp = diag(records, 'L2-01a', 'prop_i_j swapped');
  const dUse = diag(records, 'L2-01a', 'daily fuel use swapped');
  if (dProp && dUse) {
    p(`In Method 2 the block’s baseline emission factor weights each fuel by daily fuel use × NCV and does not read prop_i_j. Swapping prop_i_j between natural gas and LPG, the error recorded in the GS11817 verification, left the factor at ${dProp.outputs['case2.EFb_input']} tCO2e/TJ. Swapping daily fuel use gave ${dUse.outputs['case2.EFb_input']}, the detects value for swapped shares. MECD v2.0 Eq. 2 weights by Prop_i,j, the share of baseline input energy; the block’s weighting is the form of MECD v1.1 Eq. 2. The two agree only when the daily fuel use and NCV entered imply the same shares as Prop_i,j. In the policy’s published GS11817 test fixtures they do not: daily fuel use × NCV gives wood, natural gas and LPG about 0.78, 0.08 and 0.14 of input energy, against Prop_i,j of 0.80, 0.11 and 0.09.`);
    p();
  }
  const dEta = diag(records, 'L2-03d', 'mean efficiency entered');
  const r03d = records.find((x) => x.case_id === 'L2-03d');
  if (dEta && r03d && r03d.extra_outputs) {
    const adjTj = r03d.extra_outputs['project_emission_electricity.egp_useful_y_adj'];
    p(`In Method 1 the block reads one project-device efficiency and no 90/10 result. Its schema has eta_p_mean and eta_p_lb90 fields, but the calculation does not read them. L2-03d passed because the harness entered the lower bound, as §8.3.2.2 requires. With the mean of 0.85 in that field, which is how the published fixtures fill it, the block returned BE_unc of ${dEta.outputs['emission_reduction.be_unc_y']} tCO2e, the detects value "${dEta.detects_matched.join('; ')}". The 90/10 selection therefore depends on what is typed into the form. The block also reports egp_useful_y_adj as ${adjTj} TJ (${Number((adjTj / 0.0036).toPrecision(6))} MWh), which includes the meter-error uplift. That value does not enter the baseline, which used 8.0 MWh, but a reader of the output sees the uplifted figure under the "adj" name that Eq. 12 uses for uncertainty-adjusted useful energy. Open question Q07 in L2-03 describes the same ambiguity in the methodology.`);
    p();
  }
  const dGap = diag(records, 'L2-09a', 'recorded energy and gap shares');
  if (dGap) {
    const o = dGap.outputs;
    p(`When the L2-09a devices were entered as recorded energy with gap shares, so that the block applied its own gap rule, it used two different energy totals. The activity side used ${oneDecimal(o['project_emission_electricity.egp_input_y_raw'])} MWh: D-1204 (60% missing) was excluded, and D-1203 (20% missing) was replaced by 0.15 MWh, the smallest device total in the fleet, under the rule described for L1-05a. The Method 2 baseline used ${oneDecimal(o['case2.EGp_d_y'])} MWh, the sum of all recorded energy, because the baseline adds the per-device values without applying the gap rule. An excluded device’s recorded energy therefore still enters baseline emissions. The detects entry "Excluded device's recorded energy kept in the total" describes this error; its figure of 2.1 MWh differs because D-1203 also enters here unfilled.`);
    p();
  }
  const sf = records.filter((r) => r.schema_form_check);
  if (sf.length) {
    const allSame = sf.every((r) => r.schema_form_check.compared_values_unchanged);
    p(`${andList(sf.map((r) => r.case_id))} were run with energy given per device, the form the gap rule needs, which the code accepts and the ER schema does not describe. ${allSame ? 'Rerun with EGp_d_y as one number, the schema form, each gave the same compared values.' : 'Rerun with EGp_d_y as one number, at least one case gave different values; see schema_form_check in results.json.'}`);
    p();
  }

  p('## Possible vector errors');
  p();
  p('The expected values of all 41 cases were rechecked by hand against the MECD v2.0 equations and clauses they cite, and none was found to disagree. One diagnostic value was wrong in the first draft: in L1-03b the detects entry "Conflicting values summed" gave 4.9 kWh, where adding the case\'s records gives 1.4 + 0.8 + 2.6 + 1.1 = 5.9 kWh. It was corrected in the vector before release 0.1.0. No pass or fail depended on it.');
  p();
  for (const e of POSSIBLE_VECTOR_ERRORS) p('- ' + e);
  if (POSSIBLE_VECTOR_ERRORS.length) p();

  p('## Mapping decisions that affect a result');
  p();
  p('The full mapping is in `mapping.js`. These are the decisions on which a pass or fail turns.');
  p();
  p('- L2-01: each fuel’s share of baseline input energy was entered as its daily fuel use, with NCV 1, because that is what the block’s Method 2 factor weights by. prop_i_j was set to the same share but is not read (see Other observations). This decides L2-01a.');
  p('- BAU: no outside BAU figure was entered in L2-05 or L2-09, because Eq. 16 defines BAU_y from BE_unc,y and the vectors supply none. Entering BE_unc,y as the outside figure would make BAU_t match, but only because the harness would have computed Eq. 16 for the block. This decides the BAU mismatch in L2-05a, L2-05b and L2-09a.');
  p('- Embodied emissions: n_disseminated_y was entered as the devices commissioned within the monitoring period, the meaning the schema gives it. Entering the cohort size instead changes the block’s figure (1.7 tCO2e in L2-07b, 0.068 tCO2e in L2-09a) but not the result, because the block never divides the factor by five.');
  p('- Users for the per-capita cap: the block counts users as household size × household count and has no input for operational devices. Operational devices were entered as households, which gives the count Eq. 11 describes (L2-05a, L2-05b, L2-07b). In L2-09a the three devices included in the calculation were entered, as declared.');
  p('- L2-03d: the lower-bound efficiency was entered, because the block has no input for the 90/10 result. With the mean the case would fail (see Other observations).');
  p('- L1-05: the device total and gap share were entered from the values the vector states for the upstream step, because the block takes both as given. The day counts, gap share and recorded energy are therefore listed as inputs, not compared.');
  p('- L2-04: BE_y, AE_y and the embodied deduction are vector parameters but block outputs, so inputs were constructed to reproduce them (10 MWh, R_SC,stat 8, EF_b,input 90 tCO2e/TJ, grid factor 0.60 with losses of 10%, and four devices). The harness checks that the block reproduced all three before comparing the leakage keys.');
  p('- L2-09a: the devices were entered with the credited energies the vector states as its Layer 1 results, not with recorded energies and gap shares. The other form is the diagnostic described above.');
  p('- Administrative fields that the block requires before it will run, and on which no expected key depends: performance-retest dates covering the period, an equal pair of baseline-consistency shares, a de minimis justification text, a calendar-year period where the vector states none, and a zero grid factor where activity emissions are not tested.');
  p('- Units: MPE and gap shares are fractions in the vectors and percentages in the block (multiplied by 100). Energy is converted between kWh, MWh and TJ only to compare like with like, and each conversion is named in `mapping.js`. The block rounds every reported value to seven decimal places, which is within every tolerance used here.');
  p();
  return L.join('\n') + '\n';
}

module.exports = { render, warnings };
