'use strict';
// mapping.js: how each test-vector case is put to the MECD v2.0 implementation, and where
// each expected key is read back. This file is the whole mapping: run.js only executes it.
//
// Rules the mapping follows.
//
// 1. Inputs come from the case's `input`, the vector's `parameters` and the case's
//    `declared` choices. Expected outputs are never used as inputs, with one stated
//    exception: where the policy takes as given a quantity that an upstream step derives
//    (a device's recorded energy and gap share, in L1-05), the harness enters the value the
//    vector states for that upstream step, and the key is reported as an input, not compared.
// 2. Where the policy takes as input a quantity that the methodology derives by a rule (the
//    activity efficiency after the 90/10 test, the devices disseminated in the period), the
//    harness enters the value the vector's working gives, and the note says the rule sits
//    outside the policy. The harness never performs the step a case exists to test. If it
//    would have to, the case is not expressible.
// 3. Some fields are needed only to get past the block's own validation (performance retest
//    dates, the baseline-consistency pair, a de minimis justification text, an energy figure
//    where the vector has none). They are marked "administrative" and no expected key depends
//    on them.
// 4. Units are converted only to compare like with like. Each conversion is named.

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

// The policy's field name for project-device efficiency contains a Greek eta (U+03B7).
const ETA_FIELD = 'energy_efficiency_pd_ηp_d_y';

// Fraction to percent. The vectors give the meter MPE and gap shares as fractions; the
// policy reads percentages. The product is rounded to 10 significant figures so that a
// boundary value such as 0.025 becomes exactly 2.5 and not 2.5000000000000004.
function pct(fraction) {
  return Number((fraction * 100).toPrecision(10));
}

function kwhToMwh(kwh) {
  return kwh === null ? null : kwh / 1000;
}

function addYears(isoDate, years) {
  const d = new Date(isoDate + 'T00:00:00Z');
  return new Date(Date.UTC(d.getUTCFullYear() + years, d.getUTCMonth(), d.getUTCDate()))
    .toISOString().slice(0, 10);
}

// Devices disseminated during the monitoring period: the meaning of the policy's input
// n_disseminated_y ("Total number of project devices disseminated during the monitoring
// period", Leakage Emissions schema). A cohort counts if its commissioning date falls on or
// between the period's first and last day.
function disseminatedInPeriod(cohorts, period) {
  return cohorts
    .filter((c) => c.commissioned >= period.start && c.commissioned <= period.end)
    .reduce((n, c) => n + c.devices, 0);
}

// Vectors L2-01 to L2-05 state no monitoring period. The policy needs one; a calendar year
// is entered. No annual quantity in the policy depends on it (the policy scales nothing by
// period length, see L2-07).
const DEFAULT_PERIOD = { start: '2026-01-01', end: '2026-12-31' };

// One synthetic baseline fuel row whose combined factor equals a given EF_b,input. Used where
// a vector gives EF_b,input as a number rather than a fuel mix. With daily fuel use 1 and NCV 1
// the block's Method 2 factor, sum(use x NCV x EF) / sum(use x NCV), equals ef_b_i_co2.
function syntheticBaselineRow(efTco2PerTj) {
  return {
    fuel_type: 'Synthetic baseline fuel', // a name that does not trigger the block's fNRB rule (wood, charcoal)
    fuel_group: 'Fossil fuel',            // ditto
    apply_fNRB: false,                    // no fNRB multiplication
    prop_i_j: 1,                          // single fuel, all of the baseline
    ef_b_i_co2: efTco2PerTj,              // carries the whole factor, tCO2e/TJ
    ef_b_i_non_co2: 0,                    // folded into ef_b_i_co2
    uef_b_i: 0,                           // folded into ef_b_i_co2
    fnrb_i_y: 1,                          // not applied (apply_fNRB false)
    dailyfuelUsageKg: 1,                  // weight in the block's factor; only ratios matter
    netCalorificValueTJPerTonne_NCVb_fuel: 1, // weight in the block's factor; only ratios matter
    eta_b_i_j_mean: 1,                    // used only by Method 1 (see L2-03d)
  };
}

// Baseline rows for a fuel mix given as {name: {prop, EF_CO2, fNRB, EF_nonCO2, UEF}}, as in
// L2-01. MECD v2.0 Eq. 2 weights each fuel by Prop_i,j, its share of baseline input energy.
// The block's Method 2 factor does not read prop_i_j: it weights each row by daily fuel use x
// NCV, which is the row's input energy (the MECD v1.1 Eq. 2 form). The share of input energy
// is therefore entered where the block reads it: daily fuel use = prop and NCV = 1, so that
// use x NCV = prop. prop_i_j is set to the same value because the schema describes it as
// Prop_i,j. A diagnostic run in L2-01a shows that prop_i_j does not affect the factor.
const FUEL_NAMES = { wood: 'Wood', charcoal: 'Charcoal', natural_gas: 'Natural gas', LPG: 'LPG', kerosene: 'Kerosene' };
function fuelMixRows(fuels) {
  return Object.entries(fuels).map(([name, f]) => ({
    fuel_type: FUEL_NAMES[name] || name, // fuel name; the block keys its fNRB rule on "wood" and "charcoal"
    apply_fNRB: true,                     // Eq. 2 multiplies EF_CO2 by fNRB for every fuel; the vector gives fNRB for every fuel
    prop_i_j: f.prop,                     // Prop_i,j as the schema labels it (not read by the Method 2 factor)
    ef_b_i_co2: f.EF_CO2,                 // EF_b,i,CO2, tCO2/TJ
    fnrb_i_y: f.fNRB,                     // fNRB_i,y
    ef_b_i_non_co2: f.EF_nonCO2,          // EF_b,i,non-CO2, tCO2e/TJ
    uef_b_i: f.UEF,                       // UEF_b,i, tCO2e/TJ
    dailyfuelUsageKg: f.prop,             // share of baseline input energy, entered where the block weights by it
    netCalorificValueTJPerTonne_NCVb_fuel: 1, // with use = prop, use x NCV = prop
  }));
}

// Method 2 baseline section (case2).
function case2({ rows, rsc, pCap, householdSize, households, daf }) {
  const c = {
    baseline_emission_case_common_values: rows, // baseline fuel rows, see above
    sc_b_mean: rsc,               // SC_b,mean. With SC_p,mean = 1 the block's ratio SC_b / SC_p equals R_SC,stat
    sc_p_mean: 1,                 // SC_p,mean
    sc_ratio_precision_met: true, // 90/10 met, so the block uses the mean ratio; the vectors give R_SC,stat directly
    mwhToTjConversionFactor_case2: 0.0036, // MWh to TJ. If omitted the block uses 1
  };
  if (pCap !== undefined) c.p_cap = pCap;                          // P_CAP, TJ per person per year
  if (householdSize !== undefined) c.household_size_project = householdSize; // HS_p
  if (households !== undefined) c.household_count = households;   // the block's N_users = household_size_project x household_count
  if (daf !== undefined) c.daf_net_zero = daf;                     // DAF_NetZero
  return c;
}

// Electricity branch (project_emission_electricity).
function electricity({ efEl = 0, tdl = 0, mpe = 0, devicesMwh, totalMwh, eta, etaMean, etaLb90 }) {
  const e = {
    EFel_y: efEl,                  // EF_el,y, tCO2e/MWh
    TDL_j_y: tdl,                  // TDL_y, fraction
    meter_mpe_pct: pct(mpe),       // MPE, percent (vector fraction x 100)
    mwhToTjConversionFactor_electricity: 0.0036, // MWh to TJ, used for useful energy
  };
  if (devicesMwh) {
    // Per-device form: one row per device with its energy for the period in MWh and its gap
    // share in percent. The block's code accepts this form (EGp_d_y.field0) and applies its
    // gap rule to it; the published ER schema declares EGp_d_y as a single number.
    e.EGp_d_y = {
      field0: devicesMwh.map((d) => ({
        device_id: d.id,         // device identifier from the vector
        eg_p_d_y: d.mwh,         // EG_p,d,y, MWh
        gap_pct: d.gapPct || 0,  // share of the period missing, percent
      })),
    };
  } else {
    e.EGp_d_y = totalMwh;          // EG_p,input,y as one number, MWh (the published schema form)
  }
  if (eta !== undefined) e[ETA_FIELD] = eta;        // eta_p, the only efficiency the block's Method 1 reads
  if (etaMean !== undefined) e.eta_p_mean = etaMean; // schema field; the block does not read it
  if (etaLb90 !== undefined) e.eta_p_lb90 = etaLb90; // schema field; the block does not read it
  return e;
}

// Emission-reduction document passed to pp_er_calcs.
function erDocument({ method = 'method_2_cct', period = DEFAULT_PERIOD, leakageOption = 'default_2pct', caseData, elec, nDisseminated = 0, caseId }) {
  const doc = {
    gsid: 'TEST-' + caseId,        // administrative identifier. No PDD source is passed, as in the policy, where pp_er_calcs has no source add-on
    monitoring_period: { from: period.start, to: period.end }, // monitoring period
    methodology_method: method,    // method_1_wbt or method_2_cct
    project_fuel: 'Electricity',   // electric cooking
    transition_mode: 'new_activity', // first crediting period; no transition checks
    leakage_option: leakageOption, // market-leakage option, by name
    project_emission_electricity: elec,
    leakage_emission: {
      n_disseminated_y: nDisseminated, // devices disseminated in the period; the block multiplies it by 0.017
      leakage_option: leakageOption,
    },
    // Administrative: the block refuses to run unless a performance retest is current for the
    // whole period. The last test is dated on the period's first day and the next is due two
    // years later.
    performance_monitoring_summary: {
      last_performance_test_date: period.start,
      next_retest_due_date: addYears(period.start, 2),
    },
    // Administrative: the block refuses to run without a PDD and survey baseline share to
    // compare. Equal values mean no drift and no recalculation flag.
    baseline_consistency_check: { pdd_prop_value: 1, survey_prop_value: 1 },
  };
  if (leakageOption === 'de_minimis') {
    // Administrative: the block requires a justification text for the de minimis option.
    doc.leakage_emission.de_minimis_justification = 'Declared in test vector ' + caseId + '.';
  }
  if (method === 'method_1_wbt') doc.case1 = caseData;
  else doc.case2 = caseData;
  return doc;
}

const LEAKAGE_OPTION = {
  'de minimis (MECD v2.0 Option 1)': 'de_minimis',   // matched by content, as the block names its options
  '2% default (MECD v2.0 Option 2)': 'default_2pct',
};

// Stub sources for prepare_monitoring_report, which refuses to run without a PDD and an ER
// document. Administrative: they carry identifiers only, and an empty electricity branch so
// that the block writes total_usage.
function monitoringReportSources(caseId, period) {
  return [
    { __sourceTag__: 'pdd_source', document: { credentialSubject: [{ gsid: 'TEST-' + caseId, baseline_emission_tech: {} }] } },
    {
      __sourceTag__: 'er_source',
      document: {
        credentialSubject: [{
          gsid: 'TEST-' + caseId,
          methodology_method: 'method_2_cct',
          project_fuel: 'Electricity',
          monitoring_period: { from: period.start, to: period.end },
          emission_reduction: {},
          project_emission_electricity: {},
        }],
      },
    },
  ];
}

// ---------------------------------------------------------------------------
// Where expected keys are read back
// ---------------------------------------------------------------------------
// `from` lists output paths in the block's result. Every listed path must match for the key to
// match, so a quantity the block reports in two places is checked in both. `{case}` is case1
// for Method 1 and case2 for Method 2. `convert` turns the block's unit into the vector's.

const ER_OUTPUTS = {
  EF_b_input: { from: ['case2.EFb_input'], note: 'EF_b,input (Eq. 2), stored rounded to 7 decimals' },
  EG_p_input_mwh: {
    from: ['project_emission_electricity.egp_input_y_raw', 'case2.EGp_d_y'],
    note: 'EG_p,input,y in MWh. egp_input_y_raw is the energy the activity side uses (after the gap rule, before MPE); case2.EGp_d_y is the energy the Method 2 baseline uses',
  },
  EG_adj_mwh: { from: ['project_emission_electricity.egp_input_y_adj'], note: 'EG_p,d,y,adj summed (Eq. 24), after the MPE uplift' },
  AE_elec_t: { from: ['project_emission_electricity.ae_elec_y'], note: 'AE_elec,y (Eq. 24)' },
  AE_t: { from: ['emission_reduction.ae_y'], note: 'AE_y (Eq. 23)' },
  EG_b_back_calc_TJ: { from: ['{case}.egb_back_calc_y'], note: 'EG_b,back-calc,y in TJ. The block divides unadjusted baseline emissions by EF_b,input, which equals Eq. 9 numerically' },
  EG_b_adj_TJ: { from: ['{case}.egb_adj'], note: 'EG_b,adj (Eq. 11), TJ' },
  cap_binding: { from: ['{case}.cap_applied', 'emission_reduction.cap_applied'], note: 'true when the per-capita cap is applied' },
  BE_unc_t: { from: ['emission_reduction.be_unc_y'], note: 'BE_unc,y (Eqs. 12 to 14)' },
  BE_adj_t: { from: ['emission_reduction.be_adj_y'], note: 'BE_adj,y (Eq. 15)' },
  BAU_t: { from: ['emission_reduction.bau_y'], note: 'BAU_y (Eq. 16). With no bau_y input the block sets it to BE_adj,y' },
  BE_t: { from: ['emission_reduction.be_y'], note: 'BE_y (Eq. 17)' },
  LE_market_t: { from: ['leakage_emission.le_market_y', 'emission_reduction.le_market_y'], note: 'LE_Market,y (Eq. 29)' },
  LE_embodied_t: { from: ['leakage_emission.le_embodied_y', 'emission_reduction.le_embodied_y'], note: 'LE_Embodied,y (Eqs. 27 and 28)' },
  LE_t: { from: ['leakage_emission.le_y', 'emission_reduction.le_y'], note: 'LE_y (Eq. 26)' },
  ER_t: { from: ['emission_reduction.er_y'], note: 'ER_y (Eq. 30), unrounded' },
  EG_p_useful_adj_mwh: {
    from: ['case1.EGp_useful_y'],
    convert: (tj) => tj / 0.0036,
    note: 'EG_p,useful,y,adj, the useful energy the Method 1 baseline uses, reported in TJ and converted to MWh by dividing by 0.0036. The block also reports project_emission_electricity.egp_useful_y_adj, which carries the MPE uplift and does not enter the baseline; see the note',
  },
  'parameters_used.EF_el': { from: ['project_emission_electricity.EFel_y'], note: 'grid factor named in the output credential next to ae_elec_y; the block computes with this same field' },
  'parameters_used.TDL': { from: ['project_emission_electricity.TDL_j_y'], note: 'grid losses named in the output credential next to ae_elec_y; the block computes with this same field' },
  energy_credited_kwh: {
    from: ['project_emission_electricity.egp_input_y_raw'],
    convert: (mwh) => mwh * 1000,
    note: 'the device energy that enters the calculation after the block’s gap rule, MWh converted to kWh (single-device cases only)',
  },
  included: {
    from: ['project_emission_electricity.excluded_device_count'],
    convert: (n) => n === 0,
    note: 'true when the block excluded no device (single-device cases only)',
  },
  gap_treatment: {
    from: ['project_emission_electricity.gap_rule_applied'],
    convert: (r) => ({ '25th_percentile': 'fill', exclusion: 'exclude', none: 'none' }[r] || r),
    note: 'gap_rule_applied: 25th_percentile read as fill, exclusion as exclude. The block has no no-fill option',
  },
};

// Expected keys the emission-reduction block does not report, and why.
const ER_NOT_REPORTED = {
  cap_TJ: 'The block computes P_CAP x N_users internally but writes it to no output field.',
  household_cap_TJ: 'The block has no per-household cap and reports no cap value.',
  delta_t: 'The block reports bau_y and be_y but not their difference (Eq. 18).',
  EG_p_input_TJ: 'The block converts energy to TJ inside the baseline product and reports no TJ value of EG_p,input,y.',
  credits: 'The block reports er_y unrounded. The minted quantity is the verification report field verified_emission_reductions, entered by the VVB; no block rounds er_y.',
  devices_deducted: 'The block’s only embodied input is n_disseminated_y, which it echoes; it reports no count of devices deducted.',
  period_fraction: 'The block computes the period length but reports and applies no period fraction.',
  'parameters_used.parameter_set_version': 'The ER schema has no field for a parameter-set version.',
  p25_kwh: 'The block reports no replacement value.',
  energy_filled_kwh: 'The block replaces the device’s total; it reports no filled amount.',
};

// Keys entered as inputs (rule 1 above) rather than read back.
const L1_05_INPUT_KEYS = {
  energy_recorded_kwh: 'Entered as the device’s eg_p_d_y. The policy receives a device total; it does not sum daily records.',
  gap_share: 'Entered as the device’s gap_pct. The policy receives the gap share; it does not count days.',
  days_with_data: 'Upstream count. The policy receives the gap share, not day counts.',
  days_missing: 'Upstream count. The policy receives the gap share, not day counts.',
};

const MR_OUTPUTS = {
  energy_recorded_kwh: {
    from: ['0.project_emission_electricity.total_usage.eg_p_d_y'],
    convert: (mwh) => mwh * 1000,
    note: 'total_usage.eg_p_d_y of the monitoring report. The block sums the rows and divides by 1000; rows are entered in kWh, so the total is MWh and is converted back to kWh',
  },
};
const MR_NOT_REPORTED = {
  days_with_data: 'The block counts unique device IDs, not days.',
  days_missing: 'The block has no period day count.',
  records_collapsed: 'The block reports no collapsed records.',
  exceptions: 'The block reports no exceptions.',
};

// ---------------------------------------------------------------------------
// Cases
// ---------------------------------------------------------------------------

function notExpressible(reason) {
  return { expressible: false, reason };
}

// Shared reasons.
const L1_01_REASON =
  'MECD v2.0 sets no physical ceiling and the policy has no input for one. The policy receives no hourly readings: its device-level intake (the Daily Usage schema) holds one energy value per device and date window, and pp_er_calcs receives period totals. The ceiling check sits upstream of the policy.';
const L1_02_REASON =
  'The case tests whether a day with a zero record and a day with no record are counted apart. The policy counts no days: pp_er_calcs takes each device’s gap share already computed (gap_pct), and the monitoring-report block sums whatever rows it receives. The declared percentile method and basis have no input (see L1-06).';
const L1_06_REASON =
  'The percentile method is fixed in the block and cannot be declared. It is also taken over different values: the block sorts the positive period totals of all devices in the fleet, takes the k-th smallest where k is n ÷ 4 rounded down (at least 1), and replaces the device’s whole total with it. The daily values of one device, which this vector uses, never reach the block.';
const L1_07_REASON =
  'The case tests the day from which possible data is counted. The block takes the gap share already computed and has no input for a registration date or for the start of possible data, so the choice is made before the policy.';
const L2_06_COHORT_REASON =
  'The block’s only embodied input is n_disseminated_y, the devices disseminated in the monitoring period, which it multiplies by the full 0.017 tCO2e. It holds no commissioning dates or technical lifetimes, so it cannot carry a cohort forward for five years. Under any count it applies the whole factor (see L2-06b).';
const L2_08_REASON =
  'The block calculates the fleet only. It has no per-device or per-vintage emission-reduction output and does not round to whole credits. Its embodied input is a device count multiplied by 0.017 tCO2e, so the annual per-device deduction of 0.0034 tCO2e has no input either.';

function l1_03(v, c) {
  const period = v.parameters.period;
  return {
    block: 'prepare_monitoring_report',
    documents: [{
      document: {
        credentialSubject: [{
          field0: c.input.daily_kwh.map((r) => ({
            device_id: v.parameters.device, // the vector's device ID
            date_from: r.date,              // one row per daily record: the window is that day
            date_to: r.date,
            eg_p_d_y: r.kwh,                // daily energy in kWh; null kept as null (an empty row)
          })),
        }],
      },
    }],
    sources: monitoringReportSources(c.id, period),
    outputs: MR_OUTPUTS,
    notReported: MR_NOT_REPORTED,
  };
}

function l1_05(v, c) {
  const e = c.expected;
  return {
    block: 'pp_er_calcs',
    document: erDocument({
      caseId: c.id,
      period: v.parameters.period,
      caseData: case2({ rows: [syntheticBaselineRow(1)], rsc: 1 }), // administrative baseline; no expected key depends on it
      elec: electricity({
        devicesMwh: [{
          id: v.parameters.device,
          mwh: kwhToMwh(e.energy_recorded_kwh), // rule 1: the device total the vector states, kWh to MWh
          gapPct: pct(e.gap_share),             // rule 1: the gap share the vector states, as a percentage
        }],
      }),
    }),
    method: 'method_2_cct',
    inputKeys: L1_05_INPUT_KEYS,
    note: 'Run through the per-device form of pp_er_calcs, the only place the policy applies the MECD v2.0 gap rule. The ER schema declares EGp_d_y as one number, so this form is reachable through the code but not through the published schema.',
  };
}

function l2_01(v, c, ctx = {}) {
  const fuels = (c.input && c.input.fuels) || v.parameters.fuels;
  let rows = fuelMixRows(fuels);
  if (ctx.mutateRows) rows = ctx.mutateRows(rows);
  return {
    block: 'pp_er_calcs',
    document: erDocument({
      caseId: c.id,
      caseData: case2({ rows, rsc: 1 }), // R_SC,stat is irrelevant to EF_b,input; 1 entered
      elec: electricity({ totalMwh: 0 }), // administrative: the vector has no energy
    }),
    method: 'method_2_cct',
    note: 'Each fuel’s share of baseline input energy was entered as its daily fuel use with NCV 1, because the block’s Method 2 factor weights each fuel by daily fuel use x NCV and does not read prop_i_j. The diagnostics show this: swapping prop_i_j between natural gas and LPG leaves the factor unchanged, and swapping daily fuel use changes it.',
  };
}

function l2_02(v, c) {
  const p = v.parameters;
  return {
    block: 'pp_er_calcs',
    document: erDocument({
      caseId: c.id,
      caseData: case2({ rows: [syntheticBaselineRow(100)], rsc: 1 }), // administrative baseline
      elec: electricity({
        efEl: p.parameter_set.EF_el, // EF_el,y from the supplied parameter set
        tdl: p.parameter_set.TDL,    // TDL_y from the supplied parameter set
        mpe: p.meter_mpe,            // MPE fraction, entered as percent
        devicesMwh: Object.entries(p.devices_mwh).map(([id, mwh]) => ({ id, mwh })),
      }),
    }),
    method: 'method_2_cct',
    note: 'The parameter-set version label has no field in the ER schema. EFel_y and TDL_j_y appear in the output credential beside ae_elec_y, and the block computes with those same fields, so the values it names are the values it used.',
  };
}

function l2_03(v, c, ctx = {}) {
  const p = v.parameters;
  const i = c.input;
  const devices = Object.entries(p.devices_mwh).map(([id, mwh]) => ({ id, mwh }));
  if (i.eta_p_mean === undefined) {
    // Method 2, cases a to c.
    return {
      block: 'pp_er_calcs',
      document: erDocument({
        caseId: c.id,
        caseData: case2({ rows: [syntheticBaselineRow(p.EF_b_input)], rsc: p.R_SC_stat }),
        elec: electricity({ efEl: p.EF_el, tdl: p.TDL, mpe: i.meter_mpe, devicesMwh: devices }),
      }),
      method: 'method_2_cct',
    };
  }
  // Method 1, case d. The block's Method 1 reads EGp_d_y as one number only, so the fleet
  // total is entered in that form.
  const totalMwh = devices.reduce((s, d) => s + d.mwh, 0);
  // Rule 2: MECD v2.0 §8.3.2.2 selects the lower bound when the 90/10 test fails. The block
  // has no input for the test result and reads one efficiency, so the harness enters the
  // value the vector's working uses. ctx.eta overrides it for the diagnostic run.
  const eta = ctx.eta !== undefined ? ctx.eta : (i.eta_p_9010_met ? i.eta_p_mean : i.eta_p_LB90);
  return {
    block: 'pp_er_calcs',
    document: erDocument({
      caseId: c.id,
      method: 'method_1_wbt',
      caseData: {
        // One synthetic row with EF 400 and baseline efficiency 1, so that the block's
        // EF_b,useful = sum(use x EF x NCV x prop) / sum(use x NCV x eta_b x prop) = 400 =
        // the vector's EF_b,useful,adj.
        baseline_emission_case_common_values: [Object.assign(syntheticBaselineRow(i.EF_b_useful_adj), { eta_b_i_j_mean: 1 })],
        baseline_precision_met: true, // baseline efficiency mean used; the vector gives the adjusted factor directly
      },
      elec: electricity({
        efEl: p.EF_el, tdl: p.TDL, mpe: i.meter_mpe,
        totalMwh,               // EG_p,input,y, MWh
        eta,                    // eta_p entered after the 90/10 selection
        etaMean: i.eta_p_mean,  // also entered in the schema's own fields, which the block does not read
        etaLb90: i.eta_p_LB90,
      }),
    }),
    method: 'method_1_wbt',
    note: 'The block reads one project-device efficiency and no 90/10 result, and does not read the eta_p_mean and eta_p_lb90 fields its schema provides. The harness entered the lower bound, as §8.3.2.2 requires and the working states, so the choice between mean and lower bound was not made by the block.',
  };
}

function l2_04(v, c) {
  const p = v.parameters;
  // The block computes BE_y, AE_y and LE_Embodied,y itself. Inputs are constructed so that it
  // reproduces the vector's parameters (BE_y 25.92, AE_y 6.6, LE_Embodied 0.068), and run.js
  // checks that it did before comparing the leakage keys:
  //   BE_y = 10 MWh x 8 x 0.0036 x 90 tCO2e/TJ = 25.92 (no DAF, cap not given)
  //   AE_y = 10 MWh x 0.60 x (1 + 0.10) = 6.6 (MPE 0)
  //   LE_Embodied = 4 devices x 0.017 = 0.068
  return {
    block: 'pp_er_calcs',
    document: erDocument({
      caseId: c.id,
      leakageOption: LEAKAGE_OPTION[c.declared.leakage_option],
      caseData: case2({ rows: [syntheticBaselineRow(90)], rsc: 8 }),
      elec: electricity({ efEl: 0.6, tdl: 0.1, mpe: 0, totalMwh: 10 }),
      nDisseminated: 4,
    }),
    method: 'method_2_cct',
    preconditions: { BE_t: p.BE_t, AE_t: p.AE_t, LE_embodied_t: p.LE_embodied_t },
    note: 'BE_y, AE_y and LE_Embodied,y are parameters of the vector but outputs of the block, so inputs were constructed to reproduce them; the block reproduced all three.',
  };
}

function l2_05(v, c) {
  const p = v.parameters;
  return {
    block: 'pp_er_calcs',
    document: erDocument({
      caseId: c.id,
      caseData: case2({
        rows: [syntheticBaselineRow(p.EF_b_input)],
        rsc: p.R_SC_stat,
        pCap: p.P_CAP_TJ_per_person_year,
        householdSize: p.household_size,
        // Declared cap scope "fleet, users = operational devices x household size" (Eq. 11).
        // The block counts users as household_size_project x household_count and has no input
        // for operational devices; with no households in the vector, each operational device
        // is entered as one household, which gives Eq. 11's count.
        households: c.input.operational_devices,
        daf: p.DAF,
      }),
      elec: electricity({ totalMwh: c.input.EG_p_input_mwh }), // EG_p,input,y; grid factor 0 because no expected key depends on activity emissions
    }),
    method: 'method_2_cct',
    note: 'No BAU input was entered: MECD v2.0 Eq. 16 defines BAU_y as BE_unc,y, not as an outside figure, and the vector supplies none.',
  };
}

function l2_06(v, c) {
  const p = v.parameters;
  const cohorts = (c.input && c.input.cohorts) || p.cohorts;
  return {
    block: 'pp_er_calcs',
    document: erDocument({
      caseId: c.id,
      period: c.input.period,
      caseData: case2({ rows: [syntheticBaselineRow(100)], rsc: 1 }), // administrative baseline
      elec: electricity({ totalMwh: 0 }), // administrative: the vector has no energy, so only the embodied term is non-zero
      nDisseminated: disseminatedInPeriod(cohorts, c.input.period), // devices commissioned in the period (the field's definition)
    }),
    method: 'method_2_cct',
    note: 'n_disseminated_y was entered as the devices commissioned in the monitoring period, the meaning the schema gives it and the reading this case declares (or, for short-lived devices, the units in their first period). The block has no input for technical lifetime.',
  };
}

function l2_07b(v, c) {
  const p = v.parameters;
  const cohort = { commissioned: p.embodied.commissioned, devices: p.embodied.devices_in_cohort };
  return {
    block: 'pp_er_calcs',
    document: erDocument({
      caseId: c.id,
      period: p.period,
      caseData: case2({
        rows: [syntheticBaselineRow(p.EF_b_input)],
        rsc: p.R_SC_stat,
        pCap: p.P_CAP_TJ_per_person_year, // annual cap entered unscaled: the declaration is "applied in full"
        householdSize: p.household_size,
        households: p.operational_devices, // as in L2-05
      }),
      elec: electricity({ totalMwh: p.EG_p_input_mwh_in_period }),
      nDisseminated: disseminatedInPeriod([cohort], p.period), // cohort commissioned 2025-06-01, before the period: 0
    }),
    method: 'method_2_cct',
    note: 'The cohort was commissioned on 1 June 2025, before the period, so n_disseminated_y is 0 and the block deducts nothing. Entering the cohort of 100 instead would give 100 x 0.017 = 1.7 tCO2e; neither is the 0.34 tCO2e the annualised deduction requires.',
  };
}

function l2_09(v, c, ctx = {}) {
  const p = v.parameters;
  const l201 = ctx.vectors['L2-01'];
  const devices = Object.entries(p.devices).map(([id, d]) => ctx.recorded
    // Diagnostic form: each device's recorded energy and gap share, letting the block apply its own gap rule.
    ? { id, mwh: kwhToMwh(d.energy_recorded_kwh !== undefined ? d.energy_recorded_kwh : d.energy_credited_kwh), gapPct: d.gap_share ? pct(d.gap_share) : 0 }
    // Primary form: the Layer 1 results the vector states ("the Layer 1 results for four
    // devices ... run through every Method 2 step"): credited energy, gap treatment applied.
    : { id, mwh: kwhToMwh(d.energy_credited_kwh) });
  const included = Object.values(p.devices).filter((d) => d.gap_treatment !== 'exclude').length;
  return {
    block: 'pp_er_calcs',
    document: erDocument({
      caseId: c.id,
      period: p.period,
      leakageOption: LEAKAGE_OPTION[c.declared.leakage_option],
      caseData: case2({
        rows: fuelMixRows(l201.parameters.fuels), // the L2-01 fuel mix the parameters name; the block computes EF_b,input = 67.16 from it
        rsc: p.R_SC_stat,
        pCap: p.P_CAP_TJ_per_person_year,
        householdSize: p.household_size,
        households: included, // declared users_count "devices included in the calculation": 3, one household each
        daf: p.DAF,
      }),
      elec: electricity({ efEl: p.EF_el, tdl: p.TDL, mpe: p.meter_mpe, devicesMwh: devices }),
      nDisseminated: disseminatedInPeriod([{ commissioned: p.cohort.commissioned, devices: p.cohort.devices }], p.period), // cohort commissioned 2025-03-01: 0 in 2026
    }),
    method: 'method_2_cct',
    preconditions: { EF_b_input: p.EF_b_input },
    note: 'Devices entered with the credited energies the vector states (D-1203 filled to 400 kWh, D-1204 excluded at 0). The cohort was commissioned on 1 March 2025, so n_disseminated_y for 2026 is 0; entering the cohort of 4 would give 0.068 tCO2e, also not 0.0136.',
  };
}

const CASES = {
  'L1-01a': notExpressible(L1_01_REASON),
  'L1-01b': notExpressible(L1_01_REASON),
  'L1-01c': notExpressible(L1_01_REASON + ' The daily ceiling and the treatment of a flagged day have no input either.'),
  'L1-01d': notExpressible('The investigation threshold has no input, and the policy counts no flagged readings, because it applies no ceiling.'),
  'L1-01e': notExpressible('The investigation threshold has no input, and the policy counts no flagged readings, because it applies no ceiling.'),
  'L1-02a': notExpressible(L1_02_REASON),
  'L1-02b': notExpressible(L1_02_REASON + ' The block also has no option to leave a gap unfilled.'),
  'L1-03a': { build: l1_03 },
  'L1-03b': { build: l1_03 },
  'L1-04a': notExpressible('The device rows the policy receives carry a device ID, a date window and an energy value. They hold no registration or commissioning date, and the policy has no start rule, so the filter this case tests cannot be applied by the policy.'),
  'L1-05a': { build: l1_05 },
  'L1-05b': notExpressible('The block applies its replacement to every device whose gap is above 0% and below 50%. It has no option to leave the gap unfilled, so the declared choice cannot be entered.'),
  'L1-05c': { build: l1_05 },
  'L1-05d': { build: l1_05 },
  'L1-06a': notExpressible(L1_06_REASON),
  'L1-06b': notExpressible(L1_06_REASON),
  'L1-06c': notExpressible(L1_06_REASON),
  'L1-07a': notExpressible(L1_07_REASON),
  'L1-07b': notExpressible(L1_07_REASON),
  'L2-01a': {
    build: l2_01,
    diagnostics: [
      {
        id: 'prop_i_j swapped',
        description: 'Same inputs, with prop_i_j swapped between natural gas and LPG (the documented GS11817 error) and daily fuel use unchanged.',
        build: (v, c, ctx) => l2_01(v, c, Object.assign({}, ctx, { mutateRows: (rows) => swapField(rows, 'Natural gas', 'LPG', 'prop_i_j') })),
        read: ['case2.EFb_input'],
      },
      {
        id: 'daily fuel use swapped',
        description: 'Same inputs, with daily fuel use swapped between natural gas and LPG and prop_i_j unchanged.',
        build: (v, c, ctx) => l2_01(v, c, Object.assign({}, ctx, { mutateRows: (rows) => swapField(rows, 'Natural gas', 'LPG', 'dailyfuelUsageKg') })),
        read: ['case2.EFb_input'],
      },
    ],
  },
  'L2-01b': { build: l2_01 },
  'L2-02a': { build: l2_02 },
  'L2-03a': { build: l2_03 },
  'L2-03b': { build: l2_03 },
  'L2-03c': { build: l2_03 },
  'L2-03d': {
    build: l2_03,
    extraReads: ['project_emission_electricity.egp_useful_y_adj', 'project_emission_electricity.EGp_useful_y_electricity'],
    diagnostics: [
      {
        id: 'mean efficiency entered',
        description: 'Same inputs, with the mean efficiency 0.85 entered in the block’s single efficiency field, as the published fixtures do.',
        build: (v, c, ctx) => l2_03(v, c, Object.assign({}, ctx, { eta: c.input.eta_p_mean })),
        read: ['case1.EGp_useful_y', 'emission_reduction.be_unc_y'],
      },
    ],
  },
  'L2-04a': { build: l2_04 },
  'L2-04b': { build: l2_04 },
  'L2-05a': { build: l2_05 },
  'L2-05b': { build: l2_05 },
  'L2-05c': notExpressible('The block applies the cap whenever P_CAP and the number of users are given. It has no setting that computes the cap without applying it, so the declared reading of Eq. 13 cannot be entered.'),
  'L2-05d': notExpressible('The block compares one fleet total with P_CAP x N_users, where N_users is a given number or household size x household count. It has no grouping of devices into households, so the per-household cap of §14.1.4(b) cannot be entered.'),
  'L2-06a': notExpressible(L2_06_COHORT_REASON),
  'L2-06b': { build: l2_06 },
  'L2-06c': notExpressible(L2_06_COHORT_REASON),
  'L2-06d': { build: l2_06 },
  'L2-07a': notExpressible('The block scales nothing by period length: P_CAP is compared unscaled with the period’s back-calculated energy, and the embodied factor is applied in full. It computes the number of days in the period but uses it for neither, so the declared scaling cannot be entered.'),
  'L2-07b': { build: l2_07b },
  'L2-08a': notExpressible(L2_08_REASON),
  'L2-08b': notExpressible(L2_08_REASON),
  'L2-09a': {
    build: l2_09,
    diagnostics: [
      {
        id: 'recorded energy and gap shares',
        description: 'Same inputs, with each device entered as its recorded energy and gap share (D-1203: 300 kWh, 20%; D-1204: 150 kWh, 60%), so that the block applies its own gap rule.',
        build: (v, c, ctx) => l2_09(v, c, Object.assign({}, ctx, { recorded: true })),
        read: ['case2.EGp_d_y', 'project_emission_electricity.egp_input_y_raw', 'project_emission_electricity.excluded_device_count', 'emission_reduction.be_unc_y', 'emission_reduction.ae_y'],
      },
    ],
  },
};

function swapField(rows, a, b, field) {
  const ra = rows.find((r) => r.fuel_type === a);
  const rb = rows.find((r) => r.fuel_type === b);
  const t = ra[field];
  ra[field] = rb[field];
  rb[field] = t;
  return rows;
}

module.exports = { CASES, ER_OUTPUTS, ER_NOT_REPORTED, MR_OUTPUTS, MR_NOT_REPORTED };
