/**
 * MECD v2.0 -- prepare_monitoring_report.js
 *
 * DOCUMENT ASSEMBLY ONLY.
 *
 * This block does NOT contain any methodology equations.
 * All baseline, activity-emission, leakage, and ER calculations are
 * performed exclusively in pp_er_calcs.js.
 *
 * This block:
 *   - Looks up PDD and ER sources (getSourceByTag / getSourceBySchema)
 *   - Builds a monitoring report from MRV data + PDD metadata + ER results
 *   - Supports all 3 methods (method_1_wbt, method_2_cct, method_3_kpt)
 *   - Copies v2.0 leakage structure (embodied + market)
 *   - Copies the full deduction chain from ER
 *   - Includes usage_and_demographic_monitoring, ctec_integrity_summary,
 *     data_gap_summary, performance_monitoring_summary, etc.
 *   - Aggregates across multiple monitoring periods
 *
 * Guardian block pattern: documents array, sources array, done() callback.
 */

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

var safeToFixed = function (v, d) {
    if (d === undefined) d = 5;
    if (typeof v === 'number' && !Number.isNaN(v)) return Number(v.toFixed(d));
    return 0;
};

function num(value) {
    return typeof value === 'number' && !isNaN(value) ? value : Number(value || 0);
}

function deepCopy(obj) {
    if (obj === null || obj === undefined) return obj;
    return JSON.parse(JSON.stringify(obj));
}

function deriveBaselineEmissionCase(methodologyMethod) {
    if (methodologyMethod === 'method_1_wbt') return 'CASE 1';
    if (methodologyMethod === 'method_2_cct') return 'CASE 2';
    if (methodologyMethod === 'method_3_kpt') return 'CASE 3';
    return '';
}

// ---------------------------------------------------------------------------
// Source lookups
// ---------------------------------------------------------------------------

function getSourceTag(source) {
    return source && (
        source.__sourceTag__ ||
        source.sourceTag ||
        source.source_tag ||
        source.tag ||
        ''
    );
}

function getVcDocument(source) {
    if (!source) return null;
    if (source.credentialSubject) return source;
    if (source.document && source.document.credentialSubject) return source.document;
    if (source.document && source.document.document && source.document.document.credentialSubject) {
        return source.document.document;
    }
    return null;
}

function getCredentialSubject(source) {
    var doc = getVcDocument(source);
    if (!doc || !doc.credentialSubject) return null;
    return Array.isArray(doc.credentialSubject)
        ? doc.credentialSubject[0] || null
        : doc.credentialSubject;
}

function getSourceByTag(tag) {
    var src = (sources || []).find(function (s) { return getSourceTag(s) === tag; });
    return getCredentialSubject(src);
}

function getSourceBySchema(schema) {
    var src = (sources || []).find(function (s) { return s.schema === schema; });
    return getCredentialSubject(src);
}

function getSourceBySchemas(schemaList) {
    for (var i = 0; i < schemaList.length; i++) {
        var match = getSourceBySchema(schemaList[i]);
        if (match) return match;
    }
    return null;
}

function getSourceByPredicate(predicate) {
    var src = (sources || []).find(function (source) {
        var cs = getCredentialSubject(source);
        return cs ? predicate(cs, source) : false;
    });
    return getCredentialSubject(src);
}

function describeSourcesForError() {
    return (sources || []).map(function (source, index) {
        var cs = getCredentialSubject(source) || {};
        return {
            index: index,
            tag: getSourceTag(source),
            schema: source && source.schema || '',
            has_baseline_emission_tech: Boolean(cs.baseline_emission_tech),
            has_emission_reduction: Boolean(cs.emission_reduction),
            gsid: cs.gsid || cs.gs_id || (cs.project_details && (cs.project_details.gsid || cs.project_details.gs_id)) || ''
        };
    });
}

var KNOWN_PDD_SCHEMAS = [
    '#305c546b-02d0-4bad-9aa9-4a861701a214',
    '#77df81e1-b96b-44e4-8971-1d5decdfbff6',
    '#mecd-v2.0-pdd'
];

var KNOWN_ER_SCHEMAS = [
    '#699b28d3-597d-49b6-b5d6-6d3c2dd58d7e&1.0.6',
    '#a1b2c3d4-e5f6-7890-abcd-ef1234567890'
];

function looksLikePdd(cs) {
    return Boolean(
        cs &&
        cs.baseline_emission_tech &&
        (
            cs.project_details ||
            cs.baseline_fuel_taxonomy ||
            cs.gsid ||
            cs.gs_id
        )
    );
}

function looksLikeEr(cs) {
    return Boolean(
        cs &&
        cs.monitoring_period &&
        cs.emission_reduction &&
        (
            cs.case1 ||
            cs.case2 ||
            cs.case3 ||
            cs.project_fuel
        )
    );
}

// ---------------------------------------------------------------------------
// PDD compatibility helpers
// ---------------------------------------------------------------------------

function normalizeProjectId(value) {
    return String(value || '').replace(/^GS/i, '').trim();
}

function getPddGsId(pdd) {
    return (
        pdd.gsid ||
        pdd.gs_id ||
        (pdd.project_details && pdd.project_details.gsid) ||
        (pdd.project_details && pdd.project_details.gs_id) ||
        ''
    );
}

function getPddRef(pdd) {
    return (
        pdd.ref ||
        (pdd.project_details && pdd.project_details.ref) ||
        ''
    );
}

function getPddBaselineEmissionTech(pdd) {
    return (
        pdd.baseline_emission_tech ||
        (pdd.project_details && pdd.project_details.baseline_emission_tech) ||
        {}
    );
}

// ---------------------------------------------------------------------------
// MRV device row collapsing (electricity)
// ---------------------------------------------------------------------------

function collapseToSingle(rows) {
    if (!rows.length) return {};

    var number_of_devices = rows.reduce(function (sum, row) {
        return sum + (Number(row.number_of_devices) || 0);
    }, 0);

    var start_date = rows.reduce(function (min, row) {
        return (!min || new Date(row.start_date) < new Date(min))
            ? row.start_date
            : min;
    }, null);

    var end_date = rows.reduce(function (max, row) {
        return (!max || new Date(row.end_date) > new Date(max))
            ? row.end_date
            : max;
    }, null);

    var eg_p_d_y = rows.reduce(function (sum, row) {
        return sum + (Number(row.eg_p_d_y) || 0);
    }, 0);

    return {
        number_of_devices: number_of_devices,
        start_date: start_date,
        end_date: end_date,
        eg_p_d_y: eg_p_d_y / 1000
    };
}

// ---------------------------------------------------------------------------
// Copy v2.0 sub-schema sections from ER
// ---------------------------------------------------------------------------

function copySubSchema(er, key) {
    if (er && er[key]) {
        return deepCopy(er[key]);
    }
    return null;
}

// ---------------------------------------------------------------------------
// Copy the full deduction chain from ER
// ---------------------------------------------------------------------------

var DEDUCTION_CHAIN_KEYS = [
    'be_unadj_y', 'be_unc_y', 'be_adj_y', 'bau_y', 'be_y',
    'ae_y',
    'le_embodied_y', 'le_market_y', 'le_y',
    'er_y'
];

var QA_FLAG_KEYS = [
    'cap_applied', 'daf_applied', 'mpe_adjustment_applied',
    'de_minimis_leakage_accepted', 'gap_rule_applied',
    'threshold_exceeded', 'threshold_justification_required',
    'threshold_justification_status',
    'transition_mode_applied', 'transition_validation_status',
    'mid_cp_pdd_values_preserved',
    'cpr_reassessment_required', 'cpr_reassessment_completed',
    'performance_retest_overdue', 'performance_retest_status'
];

var STANDARD_ER_FLAG_KEYS = [
    'cap_applied', 'daf_applied', 'mpe_adjustment_applied',
    'de_minimis_leakage_accepted', 'gap_rule_applied'
];

function copyDeductionChain(er) {
    if (!er) return {};
    var chain = {};
    for (var i = 0; i < DEDUCTION_CHAIN_KEYS.length; i++) {
        var k = DEDUCTION_CHAIN_KEYS[i];
        if (er[k] !== undefined && er[k] !== null) {
            chain[k] = safeToFixed(num(er[k]), 5);
        }
    }
    // Also check inside emission_reduction sub-object
    if (er.emission_reduction) {
        for (var j = 0; j < DEDUCTION_CHAIN_KEYS.length; j++) {
            var k2 = DEDUCTION_CHAIN_KEYS[j];
            if (chain[k2] === undefined && er.emission_reduction[k2] !== undefined) {
                chain[k2] = safeToFixed(num(er.emission_reduction[k2]), 5);
            }
        }
    }
    return chain;
}

function getActiveCaseSource(er) {
    if (!er) return null;
    var method = er.methodology_method || '';
    if (method === 'method_1_wbt' && er.case1) return er.case1;
    if (method === 'method_2_cct' && er.case2) return er.case2;
    if (method === 'method_3_kpt' && er.case3) return er.case3;
    return er.case1 || er.case2 || er.case3 || null;
}

function copyQaFlags(er) {
    if (!er) return {};
    var flags = {};
    for (var i = 0; i < QA_FLAG_KEYS.length; i++) {
        var k = QA_FLAG_KEYS[i];
        if (er[k] !== undefined && er[k] !== null) {
            flags[k] = er[k];
        }
    }
    if (er.emission_reduction) {
        for (var j = 0; j < QA_FLAG_KEYS.length; j++) {
            var subKey = QA_FLAG_KEYS[j];
            if (flags[subKey] === undefined && er.emission_reduction[subKey] !== undefined) {
                flags[subKey] = er.emission_reduction[subKey];
            }
        }
    }
    var activeCase = getActiveCaseSource(er);
    if (activeCase) {
        for (var x = 0; x < QA_FLAG_KEYS.length; x++) {
            var caseKey = QA_FLAG_KEYS[x];
            if (flags[caseKey] === undefined && activeCase[caseKey] !== undefined) {
                flags[caseKey] = activeCase[caseKey];
            }
        }
    }
    return flags;
}

function buildEmissionReduction(er) {
    var out = copyDeductionChain(er);
    var erSource = er && er.emission_reduction ? er.emission_reduction : {};
    if (erSource.ER_y !== undefined) {
        out.ER_y = safeToFixed(num(erSource.ER_y), 5);
        out.er_y = out.ER_y;
    }
    if (erSource.er_y !== undefined) {
        out.er_y = safeToFixed(num(erSource.er_y), 5);
        out.ER_y = out.er_y;
    }
    if (out.ER_y === undefined && er && er.er_y !== undefined) {
        out.ER_y = safeToFixed(num(er.er_y), 5);
    }
    if (out.er_y === undefined && er && er.er_y !== undefined) {
        out.er_y = safeToFixed(num(er.er_y), 5);
    }
    if (out.er_y === undefined && out.ER_y !== undefined) {
        out.er_y = out.ER_y;
    }
    if (out.ER_y === undefined && out.er_y !== undefined) {
        out.ER_y = out.er_y;
    }

    var flags = copyQaFlags(er);
    for (var i = 0; i < STANDARD_ER_FLAG_KEYS.length; i++) {
        var key = STANDARD_ER_FLAG_KEYS[i];
        if (flags[key] !== undefined) {
            out[key] = flags[key];
        }
    }

    return out;
}

// ---------------------------------------------------------------------------
// Build leakage section from ER (v2.0 structure)
// ---------------------------------------------------------------------------

function buildLeakage(er) {
    var le = er.leakage_emission || {};
    return {
        leakage_option: le.leakage_option || er.leakage_option || '',
        de_minimis_justification: le.de_minimis_justification || '',
        de_minimis_evidence_summary: le.de_minimis_evidence_summary || '',
        n_disseminated_y: num(le.n_disseminated_y),
        le_embodied_y: safeToFixed(num(le.le_embodied_y), 5),
        le_market_y: safeToFixed(num(le.le_market_y), 5),
        le_y: safeToFixed(num(le.le_y || le.LE_y), 5),
        // v1.2 compat
        leakage_emission_factor: num(le.leakage_emission_factor),
        LE_y: safeToFixed(num(le.LE_y || le.le_y), 5)
    };
}

function buildMonitoringWindow(mrvList) {
    var from = '';
    var to = '';
    for (var i = 0; i < mrvList.length; i++) {
        var rows = mrvList[i].field0 || [];
        for (var j = 0; j < rows.length; j++) {
            var fromCandidate = rows[j].date_from || '';
            var toCandidate = rows[j].date_to || '';
            if (fromCandidate && (!from || new Date(fromCandidate) < new Date(from))) {
                from = fromCandidate;
            }
            if (toCandidate && (!to || new Date(toCandidate) > new Date(to))) {
                to = toCandidate;
            }
        }
    }
    return { from: from, to: to };
}

// ---------------------------------------------------------------------------
// Build a single-period monitoring report from MRV + PDD + ER
// ---------------------------------------------------------------------------

function buildSingleReport(currentMRV, pdd, er) {
    var allField0 = currentMRV.field0 || [];
    var pddBaselineEmissionTech = getPddBaselineEmissionTech(pdd);

    var method = er.methodology_method || '';

    var monitoringReport = {
        gsid: er.gsid || getPddGsId(pdd),
        methodology_method: method,
        transition_mode: er.transition_mode || '',
        monitoring_period: {
            from: allField0[0] ? allField0[0].date_from || '' : '',
            to: allField0.length ? allField0[allField0.length - 1].date_to || '' : ''
        },
        baseline_emission_tech: {
            project_technology: pddBaselineEmissionTech.project_technology || '',
            baseline_cookstove_type: pddBaselineEmissionTech.baseline_cookstove_type || '',
            project_tech_useful_lifetime: Number(pddBaselineEmissionTech.project_tech_useful_lifetime || 0),
            methodology_method: pddBaselineEmissionTech.methodology_method || method,
            project_technology_category: pddBaselineEmissionTech.project_technology_category || '',
            performance_test_protocol: pddBaselineEmissionTech.performance_test_protocol || '',
            ctec_monitoring_mode: pddBaselineEmissionTech.ctec_monitoring_mode || '',
            metering_system_description: pddBaselineEmissionTech.metering_system_description || ''
        },

        baseline_emission_case: deriveBaselineEmissionCase(method) || er.baseline_emission_case || '',
        project_fuel: er.project_fuel || ''
    };

    // ---- Method-specific baseline sections (copy from ER, no recalculation) ----

    if (method === 'method_1_wbt' || er.case1) {
        monitoringReport.case1 = deepCopy(er.case1 || {});
    }

    if (method === 'method_2_cct' || er.case2) {
        monitoringReport.case2 = deepCopy(er.case2 || {});
    }

    if (method === 'method_3_kpt' || er.case3) {
        monitoringReport.case3 = deepCopy(er.case3 || {});
    }

    // ---- Project emissions sections (copy from ER, merge MRV device data) ----

    if (er.project_emission_electricity) {
        monitoringReport.project_emission_electricity = deepCopy(er.project_emission_electricity);
        // Merge MRV total_usage from monitored device rows
        monitoringReport.project_emission_electricity.total_usage = {
            number_of_devices: allField0.length,
            start_date: allField0[0] ? allField0[0].date_from || '' : '',
            end_date: allField0.length ? allField0[allField0.length - 1].date_to || '' : '',
            eg_p_d_y: allField0.reduce(function (acc, v) { return acc + Number(v.eg_p_d_y || 0); }, 0)
        };
    }

    if (er.project_emission_fossil_fuel) {
        monitoringReport.project_emission_fossil_fuel = deepCopy(er.project_emission_fossil_fuel);
    }

    if (er.project_emission_renewable_fuel) {
        monitoringReport.project_emission_renewable_fuel = deepCopy(er.project_emission_renewable_fuel);
    }

    // ---- Consumption cap (copy from ER) ----
    if (er.project_consumption_cap) {
        monitoringReport.project_consumption_cap = deepCopy(er.project_consumption_cap);
    }

    // ---- Leakage (v2.0 structure) ----
    monitoringReport.leakage_emission = buildLeakage(er);

    // ---- Emission reduction (copy, no recalculation) ----
    monitoringReport.emission_reduction = buildEmissionReduction(er);

    // ---- Full deduction chain ----
    monitoringReport.deduction_chain = copyDeductionChain(er);

    // ---- QA flags ----
    monitoringReport.qa_flags = copyQaFlags(er);

    // ---- v2.0 monitoring sub-schemas (copy from ER) ----
    var subSchemaKeys = [
        'baseline_consistency_check',
        'ctec_integrity_summary',
        'performance_monitoring_summary',
        'dynamic_fnrb_update',
        'data_gap_summary',
        'usage_and_demographic_monitoring'
    ];
    for (var si = 0; si < subSchemaKeys.length; si++) {
        var sk = subSchemaKeys[si];
        var subVal = copySubSchema(er, sk);
        if (subVal) {
            monitoringReport[sk] = subVal;
        }
    }

    return monitoringReport;
}

// ---------------------------------------------------------------------------
// Main entry: aggregate across MRV periods
// ---------------------------------------------------------------------------

function calc() {
    // ---- Collect MRV documents ----
    var mrvList = [];
    for (var di = 0; di < documents.length; di++) {
        var doc = documents[di];
        if (!doc.document) continue;
        var cs = doc.document.credentialSubject;
        if (Array.isArray(cs)) {
            for (var ci = 0; ci < cs.length; ci++) {
                mrvList.push(cs[ci]);
            }
        }
    }

    // ---- Look up PDD and ER sources ----
    var pdd =
        getSourceByTag('pdd_source') ||
        getSourceBySchemas(KNOWN_PDD_SCHEMAS) ||
        getSourceByPredicate(looksLikePdd);

    var er =
        getSourceByTag('er_source') ||
        getSourceBySchemas(KNOWN_ER_SCHEMAS) ||
        getSourceByPredicate(looksLikeEr);

    if (!pdd) {
        throw new Error('PDD source not found. Available sources: ' + JSON.stringify(describeSourcesForError()));
    }

    if (!er) {
        throw new Error('ER source not found. Available sources: ' + JSON.stringify(describeSourcesForError()));
    }

    if (mrvList.length === 0) {
        return done([]);
    }

    // ---- GSID consistency check ----
    var pddGsid = normalizeProjectId(getPddGsId(pdd));
    var erGsid = normalizeProjectId(
        er.gsid || (er.project_details && er.project_details.gsid) || er.gs_id || ''
    );

    if (pddGsid && erGsid && pddGsid !== erGsid) {
        throw new Error('PDD and ER GSID do not match');
    }

    // ---- Aggregate across MRV periods ----
    var allDeviceRows = [];

    var template = buildSingleReport(mrvList[0], pdd, er);
    var monitoringWindow = buildMonitoringWindow(mrvList);

    for (var mi = 0; mi < mrvList.length; mi++) {
        var rpt = buildSingleReport(mrvList[mi], pdd, er);
        if (rpt.project_fuel === 'Electricity') {
            var row = (rpt.project_emission_electricity && rpt.project_emission_electricity.total_usage) || {};
            allDeviceRows.push(row);
        }
    }

    // ---- Assemble final monitoring report ----
    var finalMR = deepCopy(template);

    if (monitoringWindow.from || monitoringWindow.to) {
        finalMR.monitoring_period = {
            from: monitoringWindow.from || template.monitoring_period.from || '',
            to: monitoringWindow.to || template.monitoring_period.to || ''
        };
    }

    // Aggregate MRV-only usage rows, while keeping ER-derived totals as a mirror.
    if (finalMR.project_fuel === 'Electricity') {
        finalMR.project_emission_electricity = deepCopy(template.project_emission_electricity);
        if (allDeviceRows.length) {
            finalMR.project_emission_electricity.total_usage = collapseToSingle(allDeviceRows);
        }

        // Unique device count
        var allDeviceIds = [];
        for (var ddi = 0; ddi < mrvList.length; ddi++) {
            var mrvRows = mrvList[ddi].field0 || [];
            for (var dri = 0; dri < mrvRows.length; dri++) {
                if (mrvRows[dri].device_id) {
                    allDeviceIds.push(mrvRows[dri].device_id);
                }
            }
        }
        var uniqueIds = {};
        for (var ui = 0; ui < allDeviceIds.length; ui++) {
            uniqueIds[allDeviceIds[ui]] = true;
        }
        finalMR.project_emission_electricity.total_usage.number_of_devices =
            Object.keys(uniqueIds).length;
    }

    finalMR.leakage_emission = buildLeakage(er);
    finalMR.emission_reduction = buildEmissionReduction(er);

    // ---- Copy full deduction chain at top level ----
    finalMR.deduction_chain = copyDeductionChain(er);

    // ---- Copy QA flags ----
    finalMR.qa_flags = copyQaFlags(er);

    // ---- PDD ref ----
    var pddRef = getPddRef(pdd);
    if (pddRef) {
        finalMR.ref = pddRef;
    }

    done([finalMR]);
}

calc();