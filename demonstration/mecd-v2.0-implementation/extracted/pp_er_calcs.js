// ============================================================================
// MECD v2.0 Emission Reduction Calculator - Guardian customLogicBlock
// Canonical methodology calculator for Methods 1 (WBT), 2 (CCT), 3 (KPT)
// ============================================================================

function adjustValues(document) {
    return document;
}

// ============================================================================
// SECTION 1: HELPERS
// ============================================================================

/**
 * Multiply matching items from multiple arrays and sum the products.
 */
function SumProduct(...arrays) {
    const minLength = arrays.reduce(
        (min, current) => Math.min(min, current.length),
        Infinity
    );
    let sumProduct = 0;
    for (let i = 0; i < minLength; i++) {
        let product = arrays.reduce((acc, array) => acc * array[i], 1);
        sumProduct += product;
    }
    return sumProduct;
}

/**
 * Flatten all arrays and return the total sum.
 */
function Sum(...arrays) {
    return arrays.flat().reduce((acc, value) => acc + value, 0);
}

/**
 * Add two arrays item by item.
 */
function SumArrays(array1, array2) {
    return array1.map((value, index) => value + (array2[index] || 0));
}

/**
 * Safely round valid numbers. Returns 0 for invalid values.
 */
function safeToFixed(value, decimals = 5) {
    if (typeof value === 'number' && !isNaN(value)) {
        if (value === 0 || Math.abs(value) < Number.MIN_VALUE) {
            return value;
        }
        return Number(value.toFixed(decimals));
    }
    return 0;
}

/**
 * Helper to identify array / null / primitive types cleanly.
 */
function typeOf(value) {
    if (Array.isArray(value)) return 'array';
    if (value === null) return 'null';
    return typeof value;
}

/**
 * Safely convert any value to number.
 */
function num(value) {
    return typeof value === 'number' && !isNaN(value) ? value : Number(value || 0);
}

/**
 * Normalize efficiency: supports both decimal (0.85) and percent (85) formats.
 */
function normalizeEfficiency(value) {
    const v = num(value);
    return v > 1 ? v / 100 : v;
}

function firstNumber(...values) {
    for (const value of values) {
        if (value === undefined || value === null || value === '') continue;
        const parsed = Number(value);
        if (!Number.isNaN(parsed)) return parsed;
    }
    return null;
}

function firstBoolean(...values) {
    for (const value of values) {
        if (value === undefined || value === null || value === '') continue;
        if (typeof value === 'boolean') return value;
        if (typeof value === 'number') return value !== 0;
        if (typeof value === 'string') {
            const normalized = value.trim().toLowerCase();
            if (['true', 'yes', 'y', '1'].includes(normalized)) return true;
            if (['false', 'no', 'n', '0'].includes(normalized)) return false;
        }
    }
    return null;
}

function firstString(...values) {
    for (const value of values) {
        if (value === undefined || value === null) continue;
        const normalized = String(value).trim();
        if (normalized) return normalized;
    }
    return '';
}

function deriveBaselineEmissionCase(methodologyMethod) {
    if (methodologyMethod === 'method_1_wbt') return 'CASE 1';
    if (methodologyMethod === 'method_2_cct') return 'CASE 2';
    if (methodologyMethod === 'method_3_kpt') return 'CASE 3';
    return '';
}

function isValidIsoDate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        return false;
    }
    const date = new Date(value + 'T00:00:00Z');
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function removeInvalidDateField(target, fieldName) {
    if (!target || target[fieldName] === undefined || target[fieldName] === null) {
        return;
    }
    if (!isValidIsoDate(target[fieldName])) {
        delete target[fieldName];
    }
}

function parseIsoDateOrThrow(value, fieldName) {
    if (!isValidIsoDate(value)) {
        throw new Error(fieldName + ' must be a valid YYYY-MM-DD date');
    }
    return new Date(value + 'T00:00:00Z');
}

function addUtcYears(date, years) {
    return new Date(Date.UTC(
        date.getUTCFullYear() + years,
        date.getUTCMonth(),
        date.getUTCDate()
    ));
}

function assessPerformanceMonitoringCadence(inputs) {
    const summary = inputs.credentialSubject?.performance_monitoring_summary || {};
    const lastTestDateValue = firstString(
        summary.last_performance_test_date,
        summary.retest_date
    );
    const nextDueDateValue = firstString(summary.next_retest_due_date);

    if (!lastTestDateValue || !nextDueDateValue) {
        throw new Error(
            'performance_monitoring_summary.last_performance_test_date and next_retest_due_date are required for biennial cadence enforcement'
        );
    }

    const lastTestDate = parseIsoDateOrThrow(
        lastTestDateValue,
        'performance_monitoring_summary.last_performance_test_date'
    );
    const nextDueDate = parseIsoDateOrThrow(
        nextDueDateValue,
        'performance_monitoring_summary.next_retest_due_date'
    );
    const maximumDueDate = addUtcYears(lastTestDate, 2);

    if (nextDueDate > maximumDueDate) {
        throw new Error(
            'performance_monitoring_summary.next_retest_due_date must be no later than 2 years after last_performance_test_date'
        );
    }

    if (nextDueDate < inputs.fromDate) {
        throw new Error(
            'performance retest is overdue: next_retest_due_date is before monitoring_period.from'
        );
    }

    if (inputs.toDate > maximumDueDate || inputs.toDate > nextDueDate) {
        throw new Error(
            'performance retest is overdue: last performance test is older than 2 years by monitoring_period.to'
        );
    }

    return {
        performanceRetestOverdue: false,
        performanceRetestStatus: 'current',
        lastPerformanceTestDate: lastTestDateValue,
        nextRetestDueDate: nextDueDateValue
    };
}

/**
 * Determine whether a fuel row uses fNRB.
 * Covers charcoal, wood, and all non-renewable biomass fuel groups.
 */
function usesFnrb(value) {
    const explicitFlag = firstBoolean(
        value?.apply_fNRB,
        value?.apply_fnrb,
        value?.applies_fNRB,
        value?.applies_fnrb,
        value?.is_non_renewable_biomass,
        value?.isNonRenewableBiomass
    );
    if (explicitFlag !== null) return explicitFlag;

    const fuelGroup = String(
        value?.fuel_group ?? value?.fuelGroup ?? ''
    ).trim().toLowerCase();

    if (
        fuelGroup === 'non-renewable biomass' ||
        fuelGroup === 'non renewable biomass' ||
        fuelGroup === 'non_renewable_biomass'
    ) {
        return true;
    }

    const fuelType = String(value?.fuel_type ?? value?.fuelType ?? '')
        .trim()
        .toLowerCase();

    return fuelType === 'wood' || fuelType === 'charcoal';
}

/**
 * Extract credentialSubject from a Guardian source record.
 */
function getSubject(record) {
    if (Array.isArray(record?.document?.credentialSubject)) {
        return record.document.credentialSubject[0];
    }
    return record?.document?.credentialSubject || null;
}

/**
 * Normalize project id so GS11817 and 11817 match.
 */
function normalizeProjectId(value) {
    return String(value || '').replace(/^GS/i, '').trim();
}

/**
 * Find matching PDD source for the current ER document.
 */
function findMatchingPdd(currentCs) {
    const targetProjectId = normalizeProjectId(
        currentCs?.gsid ||
        currentCs?.gs_id ||
        currentCs?.project_details?.gsid ||
        currentCs?.project_details?.gs_id
    );

    if (!targetProjectId || !Array.isArray(sources)) {
        return null;
    }

    for (const source of sources) {
        const sourceCs = getSubject(source);
        const sourceProjectId = normalizeProjectId(
            sourceCs?.gsid ||
            sourceCs?.gs_id ||
            sourceCs?.project_details?.gsid ||
            sourceCs?.project_details?.gs_id
        );
        if (targetProjectId === sourceProjectId) {
            return sourceCs;
        }
    }

    return null;
}

function numberValuesMatch(left, right) {
    const leftNumber = firstNumber(left);
    const rightNumber = firstNumber(right);
    if (leftNumber === null || rightNumber === null) return true;
    return Math.abs(leftNumber - rightNumber) <= 1e-9;
}

function getFirstValue(source, keys) {
    if (!source) return undefined;
    for (const key of keys) {
        if (source[key] !== undefined && source[key] !== null && source[key] !== '') {
            return source[key];
        }
    }
    return undefined;
}

function getRowMatchKey(row, index) {
    const parts = [
        firstString(row?.fuel_type, row?.fuelType),
        firstString(row?.fuel_group, row?.fuelGroup),
        firstString(row?.device_type, row?.deviceType)
    ].map(function (part) {
        return part.trim().toLowerCase();
    });

    if (parts.some(function (part) { return !!part; })) {
        return parts.join('|');
    }
    return '__index_' + index;
}

function getRowsByKey(rows) {
    const byKey = {};
    for (let i = 0; i < rows.length; i++) {
        const key = getRowMatchKey(rows[i], i);
        if (byKey[key] === undefined) {
            byKey[key] = rows[i];
        }
    }
    return byKey;
}

function getActiveBaselineRows(inputs) {
    if (inputs.methodologyMethod === 'method_1_wbt') {
        return inputs.case1?.baseline_emission_case_common_values || [];
    }
    if (inputs.methodologyMethod === 'method_2_cct') {
        return inputs.case2?.baseline_emission_case_common_values || [];
    }
    if (inputs.methodologyMethod === 'method_3_kpt') {
        return inputs.case3?.baseline_kpt_rows || [];
    }
    return [];
}

function getPddBaselineRows(pdd, inputs) {
    if (!pdd) return [];
    if (Array.isArray(pdd.baseline_fuel_taxonomy) && pdd.baseline_fuel_taxonomy.length) {
        return pdd.baseline_fuel_taxonomy;
    }
    if (inputs.methodologyMethod === 'method_1_wbt') {
        return pdd.case1?.baseline_emission_case_common_values || [];
    }
    if (inputs.methodologyMethod === 'method_2_cct') {
        return pdd.case2?.baseline_emission_case_common_values || [];
    }
    if (inputs.methodologyMethod === 'method_3_kpt') {
        return pdd.case3?.baseline_kpt_rows || [];
    }
    return [];
}

function getFnrbValue(row) {
    if (!row) return null;
    return firstNumber(
        row?.fnrb_i_y,
        row?.nonRenewabilityStatusWoodyBiomass_fNRBi_y
    );
}

function setFnrbValue(row, value) {
    if (!row || value === null || value === undefined) return;
    row.fnrb_i_y = value;
    if (row.nonRenewabilityStatusWoodyBiomass_fNRBi_y !== undefined) {
        row.nonRenewabilityStatusWoodyBiomass_fNRBi_y = value;
    }
}

function firstFnrbFromRows(rows) {
    if (!Array.isArray(rows)) return null;
    for (let i = 0; i < rows.length; i++) {
        if (!usesFnrb(rows[i])) continue;
        const value = getFnrbValue(rows[i]);
        if (value !== null) return value;
    }
    for (let i = 0; i < rows.length; i++) {
        const value = getFnrbValue(rows[i]);
        if (value !== null) return value;
    }
    return null;
}

function capActiveFnrbRowsAtPrevious(inputs, pdd) {
    const activeRows = getActiveBaselineRows(inputs);
    const pddRows = getPddBaselineRows(pdd, inputs);
    const pddRowsByKey = getRowsByKey(pddRows);
    const dynamicFnrb = inputs.credentialSubject?.dynamic_fnrb_update || {};
    const fallbackCurrent = firstNumber(dynamicFnrb.fnrb_value_current);
    const dynamicPrevious = firstNumber(dynamicFnrb.fnrb_value_previous);
    const fallbackPrevious = firstNumber(
        dynamicPrevious,
        firstFnrbFromRows(pddRows)
    );

    let capped = false;
    let cappedRowsCount = 0;

    for (let i = 0; i < activeRows.length; i++) {
        const row = activeRows[i];
        const pddRow = pddRowsByKey[getRowMatchKey(row, i)] || pddRows[i];
        const rowHasFnrb = getFnrbValue(row) !== null || getFnrbValue(pddRow) !== null;
        if (!rowHasFnrb && !usesFnrb(row) && !(pddRow && usesFnrb(pddRow))) continue;

        let currentValue = getFnrbValue(row);
        const previousValue = firstNumber(dynamicPrevious, getFnrbValue(pddRow), fallbackPrevious);

        if (currentValue === null && fallbackCurrent !== null) {
            currentValue = fallbackCurrent;
            setFnrbValue(row, currentValue);
        }

        if (currentValue !== null && previousValue !== null && currentValue > previousValue) {
            setFnrbValue(row, previousValue);
            capped = true;
            cappedRowsCount++;
        }
    }

    let summaryCurrent = firstNumber(
        dynamicFnrb.fnrb_value_current,
        firstFnrbFromRows(activeRows)
    );
    const summaryPrevious = firstNumber(
        dynamicFnrb.fnrb_value_previous,
        firstFnrbFromRows(pddRows)
    );

    if (summaryCurrent !== null && summaryPrevious !== null && summaryCurrent > summaryPrevious) {
        summaryCurrent = summaryPrevious;
        capped = true;
        for (let i = 0; i < activeRows.length; i++) {
            const rowCurrent = getFnrbValue(activeRows[i]);
            if ((usesFnrb(activeRows[i]) || rowCurrent !== null) && rowCurrent !== null && rowCurrent > summaryPrevious) {
                setFnrbValue(activeRows[i], summaryPrevious);
            }
        }
    }

    const alreadyCapped = firstBoolean(dynamicFnrb.fnrb_capped_at_previous) === true &&
        summaryCurrent !== null &&
        summaryPrevious !== null &&
        summaryCurrent === summaryPrevious;

    return {
        fnrbValueCurrent: firstNumber(summaryCurrent, firstFnrbFromRows(activeRows), 0),
        fnrbValuePrevious: firstNumber(summaryPrevious, firstFnrbFromRows(pddRows), 0),
        fnrbCappedAtPrevious: capped || alreadyCapped,
        cappedRowsCount: cappedRowsCount
    };
}

function getBaselineProportionValue(row) {
    return firstNumber(
        row?.prop_i_j,
        row?.proportion_of_cooking_fuel,
        row?.prop_i,
        row?.proportion,
        row?.household_allocation_pct,
        row?.household_allocation
    );
}

function normalizeProportionToPct(value) {
    const n = firstNumber(value);
    if (n === null) return null;
    return Math.abs(n) <= 1 ? n * 100 : n;
}

function inferBaselineMaterialityPair(inputs, pdd) {
    const activeRows = getActiveBaselineRows(inputs);
    const pddRows = getPddBaselineRows(pdd, inputs);
    if (!activeRows.length || !pddRows.length) return null;

    const pddRowsByKey = getRowsByKey(pddRows);
    let selected = null;

    for (let i = 0; i < activeRows.length; i++) {
        const surveyRow = activeRows[i];
        const pddRow = pddRowsByKey[getRowMatchKey(surveyRow, i)] || pddRows[i];
        if (!pddRow) continue;

        const pddPropValue = getBaselineProportionValue(pddRow);
        const surveyPropValue = getBaselineProportionValue(surveyRow);
        const pddPropPct = normalizeProportionToPct(pddPropValue);
        const surveyPropPct = normalizeProportionToPct(surveyPropValue);

        if (pddPropPct === null || surveyPropPct === null) continue;

        const deltaPct = Math.abs(surveyPropPct - pddPropPct);
        if (!selected || deltaPct > selected.deltaPct) {
            selected = {
                pddPropValue: pddPropValue,
                surveyPropValue: surveyPropValue,
                deltaPct: deltaPct
            };
        }
    }

    return selected;
}

function assessBaselineConsistencyMateriality(inputs, pdd) {
    const check = inputs.credentialSubject?.baseline_consistency_check || {};
    const thresholdPct = firstNumber(
        check.materiality_threshold_pct,
        check.materialityThresholdPct,
        10
    );

    if (thresholdPct === null || thresholdPct < 0) {
        throw new Error('baseline_consistency_check.materiality_threshold_pct must be a non-negative number');
    }

    let pddPropValue = firstNumber(check.pdd_prop_value, check.pddPropValue);
    let surveyPropValue = firstNumber(check.survey_prop_value, check.surveyPropValue);
    let deltaPct = firstNumber(check.delta_pct, check.deltaPct);

    if (pddPropValue === null || surveyPropValue === null) {
        const inferred = inferBaselineMaterialityPair(inputs, pdd);
        if (inferred) {
            if (pddPropValue === null) pddPropValue = inferred.pddPropValue;
            if (surveyPropValue === null) surveyPropValue = inferred.surveyPropValue;
            if (deltaPct === null) deltaPct = inferred.deltaPct;
        }
    }

    if (pddPropValue === null || surveyPropValue === null) {
        throw new Error(
            'baseline_consistency_check.pdd_prop_value and survey_prop_value are required for 10 percent materiality enforcement unless matching PDD baseline rows can derive them'
        );
    }

    const pddPropPct = normalizeProportionToPct(pddPropValue);
    const surveyPropPct = normalizeProportionToPct(surveyPropValue);
    if (pddPropPct === null || surveyPropPct === null) {
        throw new Error('baseline_consistency_check pdd_prop_value and survey_prop_value must be numeric');
    }

    deltaPct = Math.abs(surveyPropPct - pddPropPct);

    return {
        pddPropValue: pddPropValue,
        surveyPropValue: surveyPropValue,
        deltaPct: deltaPct,
        materialityThresholdPct: thresholdPct,
        recalculationRequired: deltaPct > thresholdPct
    };
}

function assertAndCopyPddValue(targetRow, pddRow, fieldName, rowKeys, pddKeys, targetKeys) {
    const pddValue = getFirstValue(pddRow, pddKeys);
    if (pddValue === undefined) return false;

    const suppliedValue = getFirstValue(targetRow, rowKeys);
    if (suppliedValue !== undefined && !numberValuesMatch(suppliedValue, pddValue)) {
        throw new Error(
            'transition_mode mid_cp_transition requires PDD-source ' +
            fieldName +
            ' to be preserved; got ' +
            suppliedValue +
            ', expected ' +
            pddValue
        );
    }

    for (const key of targetKeys) {
        if (targetRow[key] === undefined || targetRow[key] === null || targetRow[key] === '') {
            targetRow[key] = pddValue;
        }
    }
    return true;
}

function assertAndCopyPddOrActiveValue(targetRow, pddRow, fieldName, rowKeys, pddKeys, targetKeys) {
    const sourceRow = getFirstValue(pddRow, pddKeys) !== undefined
        ? pddRow
        : targetRow;
    return assertAndCopyPddValue(
        targetRow,
        sourceRow,
        fieldName,
        rowKeys,
        pddKeys,
        targetKeys
    );
}

function enforceMidCpPddValues(inputs, pdd) {
    const pddRows = getPddBaselineRows(pdd, inputs);
    const activeRows = getActiveBaselineRows(inputs);
    if (!activeRows.length) {
        throw new Error(
            'transition_mode mid_cp_transition requires active baseline rows for PDD-source preservation checks'
        );
    }

    const pddRowsByKey = getRowsByKey(pddRows);
    let preservedCount = 0;

    for (let i = 0; i < activeRows.length; i++) {
        const row = activeRows[i];
        const pddRow = pddRowsByKey[getRowMatchKey(row, i)] || pddRows[i];

        if (inputs.methodologyMethod === 'method_1_wbt' || inputs.methodologyMethod === 'method_2_cct') {
            const propPreserved = assertAndCopyPddOrActiveValue(
                row,
                pddRow,
                'Prop_i,j',
                ['prop_i_j', 'proportion_of_cooking_fuel'],
                ['prop_i_j', 'proportion_of_cooking_fuel'],
                ['prop_i_j', 'proportion_of_cooking_fuel']
            );
            if (!propPreserved) {
                throw new Error(
                    'transition_mode mid_cp_transition requires PDD-source Prop_i,j on baseline row ' +
                    (i + 1)
                );
            }
            preservedCount++;

            const etaMeanPreserved = assertAndCopyPddOrActiveValue(
                row,
                pddRow,
                'eta_b_i_j_mean',
                ['eta_b_i_j_mean', 'efficiency_of_fuel_eta_b_i_j'],
                ['eta_b_i_j_mean', 'efficiency_of_fuel_eta_b_i_j'],
                ['eta_b_i_j_mean', 'efficiency_of_fuel_eta_b_i_j']
            );
            if (etaMeanPreserved) {
                preservedCount++;
            }

            const etaUb90Preserved = assertAndCopyPddOrActiveValue(
                row,
                pddRow,
                'eta_b_i_j_ub90',
                ['eta_b_i_j_ub90'],
                ['eta_b_i_j_ub90'],
                ['eta_b_i_j_ub90']
            );
            if (etaUb90Preserved) {
                preservedCount++;
            }

            const scMeanPreserved = assertAndCopyPddOrActiveValue(
                row,
                pddRow,
                'sc_b_j_mean',
                ['sc_b_j_mean', 'specific_energy_consumption_for_device'],
                ['sc_b_j_mean', 'specific_energy_consumption_for_device'],
                ['sc_b_j_mean', 'specific_energy_consumption_for_device']
            );
            if (scMeanPreserved) {
                preservedCount++;
            }

            if (
                inputs.methodologyMethod === 'method_1_wbt' &&
                !etaMeanPreserved &&
                !etaUb90Preserved
            ) {
                throw new Error(
                    'transition_mode mid_cp_transition requires PDD-source historical baseline efficiency on baseline row ' +
                    (i + 1)
                );
            }
            if (inputs.methodologyMethod === 'method_2_cct' && !scMeanPreserved) {
                throw new Error(
                    'transition_mode mid_cp_transition requires PDD-source historical baseline specific consumption on baseline row ' +
                    (i + 1)
                );
            }
        }

        if (inputs.methodologyMethod === 'method_3_kpt') {
            const kptMeanPreserved = assertAndCopyPddOrActiveValue(
                row,
                pddRow,
                'ec_b_kpt_i_mean',
                ['ec_b_kpt_i_mean'],
                ['ec_b_kpt_i_mean'],
                ['ec_b_kpt_i_mean']
            );
            if (!kptMeanPreserved) {
                throw new Error(
                    'transition_mode mid_cp_transition requires PDD-source historical KPT baseline performance on baseline row ' +
                    (i + 1)
                );
            }
            preservedCount++;

            if (assertAndCopyPddOrActiveValue(
                row,
                pddRow,
                'ec_b_kpt_i_lb90',
                ['ec_b_kpt_i_lb90'],
                ['ec_b_kpt_i_lb90'],
                ['ec_b_kpt_i_lb90']
            )) {
                preservedCount++;
            }
        }
    }

    if (preservedCount === 0) {
        throw new Error(
            'transition_mode mid_cp_transition requires active or PDD baseline rows with preservable Prop_i,j, efficiency, or KPT baseline values'
        );
    }

    return {
        preservedCount: preservedCount
    };
}

function hasBaselineReassessmentEvidence(credentialSubject) {
    const check = credentialSubject?.baseline_consistency_check || {};
    return firstBoolean(check.check_performed, check.consistency_confirmed) === true ||
        !!firstString(check.check_date, check.consistency_check_date, check.baseline_mix_source);
}

function hasPerformanceReassessmentEvidence(credentialSubject, inputs) {
    const summary = credentialSubject?.performance_monitoring_summary || {};
    if (firstBoolean(summary.retest_performed) === true) return true;
    if (firstString(summary.retest_date, summary.last_performance_test_date)) return true;

    if (inputs.methodologyMethod === 'method_1_wbt') {
        return firstNumber(summary.updated_eta_p) !== null;
    }
    if (inputs.methodologyMethod === 'method_2_cct') {
        return firstNumber(summary.updated_sc_p) !== null;
    }
    if (inputs.methodologyMethod === 'method_3_kpt') {
        return firstNumber(summary.updated_kpt_p) !== null;
    }
    return false;
}

function assessTransitionMode(inputs, pdd) {
    const mode = inputs.transitionMode || 'new_activity';
    const assessment = {
        transitionModeApplied: mode,
        transitionValidationStatus: 'new_activity_no_transition_checks',
        midCpPddValuesPreserved: false,
        cprReassessmentRequired: false,
        cprReassessmentCompleted: false
    };

    if (mode === 'mid_cp_transition') {
        enforceMidCpPddValues(inputs, pdd);
        assessment.transitionValidationStatus = 'mid_cp_pdd_values_preserved';
        assessment.midCpPddValuesPreserved = true;
        return assessment;
    }

    if (mode === 'cpr_renewal') {
        assessment.cprReassessmentRequired = true;
        const baselineReassessed = hasBaselineReassessmentEvidence(inputs.credentialSubject);
        const performanceReassessed = hasPerformanceReassessmentEvidence(inputs.credentialSubject, inputs);
        assessment.cprReassessmentCompleted = baselineReassessed && performanceReassessed;
        assessment.transitionValidationStatus = assessment.cprReassessmentCompleted
            ? 'cpr_reassessment_confirmed'
            : 'cpr_reassessment_missing';

        if (!assessment.cprReassessmentCompleted) {
            const missing = [];
            if (!baselineReassessed) missing.push('baseline_consistency_check');
            if (!performanceReassessed) missing.push('performance_monitoring_summary');
            throw new Error(
                'transition_mode cpr_renewal requires full reassessment evidence in: ' +
                missing.join(', ')
            );
        }
    }

    return assessment;
}

/**
 * Read devices from fuel branch.
 */
function getDevices(branch) {
    return branch?.device_info?.devices || [];
}

function getDeviceMeterMpePct(device, branch) {
    return firstNumber(
        device?.meter_mpe_pct,
        branch?.meter_mpe_pct,
        0
    );
}

function getDeviceGapPct(device, branch) {
    return firstNumber(
        device?.gap_pct,
        branch?.gap_pct,
        0
    );
}

function getProjectFuelShare(device, branch) {
    return firstNumber(
        device?.fuel_share_j,
        device?.prop_j,
        branch?.fuel_share_j,
        branch?.prop_j,
        1
    );
}

function getFuelAnnualUsage(device, branch) {
    return firstNumber(
        device?.annualFuelUsageByDevice_Pp_d_y,
        device?.annualFuelUsageByDevice,
        device?.Pp_d_y,
        branch?.annualFuelUsageByDevice_Pp_d_y,
        branch?.annualFuelUsageByDevice,
        branch?.Pp_d_y
    );
}

function getFuelNetCalorificValue(device, branch) {
    return firstNumber(
        device?.projectFuelNetCalorificValuePerTonne_NCVp_i,
        device?.projectFuelNetCalorificValuePerTonne,
        device?.NCVp_i,
        branch?.projectFuelNetCalorificValuePerTonne_NCVp_i,
        branch?.projectFuelNetCalorificValuePerTonne,
        branch?.NCVp_i
    );
}

function getFuelProjectEfficiency(device, branch) {
    return firstNumber(
        device?.projectDeviceEnergyEfficiency,
        device?.project_device_energy_efficiency,
        device?.eta_p_d_y,
        branch?.projectDeviceEnergyEfficiency,
        branch?.project_device_energy_efficiency,
        branch?.eta_p_d_y
    );
}

/**
 * Get project fuel emission factor from device or branch level.
 */
function getProjectFuelEmissionFactor(device, branch) {
    const explicitComposedValue =
        firstNumber(device?.ef_p_j_co2, branch?.ef_p_j_co2, 0) +
        firstNumber(device?.ef_p_j_non_co2, branch?.ef_p_j_non_co2, 0) +
        firstNumber(device?.uef_p_j, branch?.uef_p_j, 0);

    return firstNumber(
        explicitComposedValue > 0 ? explicitComposedValue : null,
        device?.projectFuelEmissionFactorTco2PerTJ_EFp_i,
        device?.projectFuelEmissionFactorTco2PerTJ,
        device?.EFp_i,
        branch?.projectFuelEmissionFactorTco2PerTJ_EFp_i,
        branch?.projectFuelEmissionFactorTco2PerTJ,
        branch?.EFp_i
    );
}

function firstArray(...values) {
    for (const value of values) {
        if (Array.isArray(value)) return value;
        if (value && Array.isArray(value.field0)) return value.field0;
        if (value && typeof value === 'object' && firstString(value.fuel_type, value.fuelType)) {
            return [value];
        }
    }
    return null;
}

/**
 * H2 multi-fuel devices can carry rows as a raw array in local samples, as
 * Guardian's object wrapper { field0: [...] }, or as one row object in schemas
 * where the nested row was imported without array semantics.
 */
function getProjectDeviceFuelRows(device) {
    const rows = firstArray(
        device?.project_device_fuel_rows,
        device?.project_fuel_rows,
        device?.fuel_rows,
        device?.fuel_mix,
        device?.fuels
    );
    return rows || [];
}

function getFuelRowShare(row) {
    return firstNumber(
        row?.share_j,
        row?.Share_j,
        row?.fuel_share_j,
        row?.project_fuel_share_j,
        row?.prop_j,
        row?.proportion
    );
}

function getFuelRowAnnualUsage(row) {
    return firstNumber(
        row?.annualFuelUsageByDevice_Pp_d_y,
        row?.annualFuelUsageByFuel_Pp_j_y,
        row?.annual_fuel_usage_tonnes,
        row?.annualFuelUsageByDevice,
        row?.Pp_j_y,
        row?.Pp_d_y
    );
}

function getFuelRowNetCalorificValue(row, device, branch) {
    return firstNumber(
        row?.projectFuelNetCalorificValuePerTonne_NCVp_i,
        row?.projectFuelNetCalorificValuePerTonne_NCVp_j,
        row?.projectFuelNetCalorificValuePerTonne,
        row?.NCVp_j,
        row?.NCVp_i,
        row?.ncv_p_j,
        device?.projectFuelNetCalorificValuePerTonne_NCVp_i,
        device?.projectFuelNetCalorificValuePerTonne,
        device?.NCVp_i,
        branch?.projectFuelNetCalorificValuePerTonne_NCVp_i,
        branch?.projectFuelNetCalorificValuePerTonne,
        branch?.NCVp_i
    );
}

function getFuelRowEfficiency(row, device, branch) {
    return firstNumber(
        row?.projectDeviceEnergyEfficiency,
        row?.project_device_energy_efficiency,
        row?.eta_p_j_y,
        row?.eta_p_d_y,
        device?.projectDeviceEnergyEfficiency,
        device?.project_device_energy_efficiency,
        device?.eta_p_d_y,
        branch?.projectDeviceEnergyEfficiency,
        branch?.project_device_energy_efficiency,
        branch?.eta_p_d_y
    );
}

function getFuelRowEmissionFactor(row, device, branch) {
    const efpCo2 = firstNumber(row?.ef_p_j_co2, row?.ef_p_i_co2, device?.ef_p_j_co2, branch?.ef_p_j_co2, 0);
    const efpNonCo2 = firstNumber(row?.ef_p_j_non_co2, row?.ef_p_i_non_co2, device?.ef_p_j_non_co2, branch?.ef_p_j_non_co2, 0);
    const uefP = firstNumber(row?.uef_p_j, row?.uef_p_i, device?.uef_p_j, branch?.uef_p_j, 0);
    const fnrbPj = firstNumber(row?.fnrb_p_j_y, row?.fnrb_p_i_y, device?.fnrb_p_j_y, branch?.fnrb_p_j_y, 1);
    const composedEf = (efpCo2 * fnrbPj) + efpNonCo2 + uefP;
    const legacyEf = firstNumber(
        row?.projectFuelEmissionFactorTco2PerTJ_EFp_i,
        row?.projectFuelEmissionFactorTco2PerTJ_EFp_j,
        row?.projectFuelEmissionFactorTco2PerTJ,
        row?.EFp_j,
        row?.EFp_i,
        device?.projectFuelEmissionFactorTco2PerTJ_EFp_i,
        device?.projectFuelEmissionFactorTco2PerTJ,
        device?.EFp_i,
        branch?.projectFuelEmissionFactorTco2PerTJ_EFp_i,
        branch?.projectFuelEmissionFactorTco2PerTJ,
        branch?.EFp_i
    );

    return composedEf === 0 && legacyEf !== null ? legacyEf : composedEf;
}

function hasFuelRowEmissionFactorSource(row, device, branch) {
    return firstNumber(
        row?.ef_p_j_co2,
        row?.ef_p_i_co2,
        row?.ef_p_j_non_co2,
        row?.ef_p_i_non_co2,
        row?.uef_p_j,
        row?.uef_p_i,
        row?.projectFuelEmissionFactorTco2PerTJ_EFp_i,
        row?.projectFuelEmissionFactorTco2PerTJ_EFp_j,
        row?.projectFuelEmissionFactorTco2PerTJ,
        row?.EFp_j,
        row?.EFp_i,
        device?.ef_p_j_co2,
        device?.ef_p_j_non_co2,
        device?.uef_p_j,
        device?.projectFuelEmissionFactorTco2PerTJ_EFp_i,
        device?.projectFuelEmissionFactorTco2PerTJ,
        device?.EFp_i,
        branch?.ef_p_j_co2,
        branch?.ef_p_j_non_co2,
        branch?.uef_p_j,
        branch?.projectFuelEmissionFactorTco2PerTJ_EFp_i,
        branch?.projectFuelEmissionFactorTco2PerTJ,
        branch?.EFp_i
    ) !== null;
}

function getDeviceFuelProfile(device, branch) {
    const explicitRows = getProjectDeviceFuelRows(device);
    const sourceRows = explicitRows.length ? explicitRows : [device || {}];
    const deviceFallbackInput =
        num(getFuelAnnualUsage(device, branch)) *
        num(getFuelNetCalorificValue(device, branch));

    let rowInputs = sourceRows.map(function (row) {
        const annualUsage = getFuelRowAnnualUsage(row);
        const ncv = getFuelRowNetCalorificValue(row, device, branch);
        const rawInput = annualUsage !== null && ncv !== null ? num(annualUsage) * num(ncv) : 0;
        return {
            row: row,
            explicitShare: getFuelRowShare(row),
            rawInput: rawInput,
            ef: getFuelRowEmissionFactor(row, device, branch),
            efficiency: getFuelRowEfficiency(row, device, branch)
        };
    });

    const shareSum = rowInputs.reduce(function (acc, item) {
        return acc + Math.max(0, num(item.explicitShare));
    }, 0);
    const allRowsHaveInput = rowInputs.length > 0 && rowInputs.every(function (item) {
        return item.rawInput > 0;
    });

    if (!allRowsHaveInput && deviceFallbackInput > 0 && shareSum > 0) {
        rowInputs = rowInputs.map(function (item) {
            return Object.assign({}, item, {
                rawInput: deviceFallbackInput * (Math.max(0, num(item.explicitShare)) / shareSum)
            });
        });
    }

    const totalRowInput = rowInputs.reduce(function (acc, item) {
        return acc + num(item.rawInput);
    }, 0);
    const totalInput = totalRowInput > 0 ? totalRowInput : deviceFallbackInput;

    const normalizedRows = rowInputs.map(function (item) {
        let share;
        if (shareSum > 0) {
            share = Math.max(0, num(item.explicitShare)) / shareSum;
        } else if (totalInput > 0) {
            share = num(item.rawInput) / totalInput;
        } else {
            share = rowInputs.length ? 1 / rowInputs.length : 1;
        }
        return Object.assign({}, item, { share: share });
    });

    const efpInput = normalizedRows.reduce(function (acc, item) {
        return acc + num(item.share) * num(item.ef);
    }, 0);
    const usefulEnergy = normalizedRows.reduce(function (acc, item) {
        return acc + num(item.rawInput) * normalizeEfficiency(item.efficiency);
    }, 0);

    return {
        hasFuelRows: explicitRows.length > 0,
        rows: normalizedRows,
        rawInput: totalInput,
        efpInput: efpInput,
        usefulEnergy: usefulEnergy,
        shareSum: shareSum
    };
}

function validateFuelBranch(branch, branchName) {
    const devices = getDevices(branch);
    if (!devices.length) {
        throw new Error(
            branchName + ' requires at least one device in device_info.devices'
        );
    }
    devices.forEach(function (device, index) {
        const missing = [];
        const fuelRows = getProjectDeviceFuelRows(device);
        const profile = getDeviceFuelProfile(device, branch);

        if (profile.rawInput <= 0) {
            if (fuelRows.length) {
                missing.push('project_device_fuel_rows with row annual usage + NCV, or device annual usage + NCV with Share_j rows');
            } else {
                missing.push('annualFuelUsageByDevice_Pp_d_y, projectFuelNetCalorificValuePerTonne_NCVp_i');
            }
        }

        const hasEfficiency = fuelRows.length
            ? fuelRows.every(function (row) { return getFuelRowEfficiency(row, device, branch) !== null; })
            : getFuelProjectEfficiency(device, branch) !== null;
        if (!hasEfficiency) {
            missing.push('projectDeviceEnergyEfficiency or project_device_fuel_rows[].projectDeviceEnergyEfficiency');
        }

        if (fuelRows.length) {
            fuelRows.forEach(function (row, rowIndex) {
                if (!hasFuelRowEmissionFactorSource(row, device, branch)) {
                    missing.push('project_device_fuel_rows[' + rowIndex + '] EF fields');
                }
            });
        } else if (getProjectFuelEmissionFactor(device, branch) === null) {
            missing.push('projectFuelEmissionFactorTco2PerTJ_EFp_i');
        }

        if (missing.length) {
            throw new Error(
                branchName + ' device ' + (index + 1) + ' missing required fields: ' + missing.join(', ')
            );
        }
    });
}

function cleanupCredentialSubjectForSchema(credentialSubject) {
    // Internal calculation helper only; CASE 1/2 schemas do not expose it.
    if (credentialSubject?.case1) {
        delete credentialSubject.case1.efb_for_back_calc;
    }
    if (credentialSubject?.case2) {
        delete credentialSubject.case2.efb_for_back_calc;
    }
    if (credentialSubject?.case3) {
        delete credentialSubject.case3.efb_for_back_calc;
        delete credentialSubject.case3.cap_applied;
    }
    if (credentialSubject?.baseline_consistency_check) {
        delete credentialSubject.baseline_consistency_check.check_performed;
        delete credentialSubject.baseline_consistency_check.check_date;
        delete credentialSubject.baseline_consistency_check.parameters_changed;
        delete credentialSubject.baseline_consistency_check.result_status;
    }
    return credentialSubject;
}

// ============================================================================
// NEW v2.0 HELPERS
// ============================================================================

const DATA_GAP_RULE_NONE = 'none';
const DATA_GAP_RULE_25TH_PERCENTILE = '25th_percentile';
const DATA_GAP_RULE_EXCLUSION = 'exclusion';
const DATA_GAP_RULE_25TH_PERCENTILE_OR_EXCLUSION = '25th_percentile_or_exclusion';

function normalizeGapRuleApplied(value) {
    if (value === true) return DATA_GAP_RULE_25TH_PERCENTILE_OR_EXCLUSION;
    if (value === false || value === undefined || value === null || value === '') {
        return DATA_GAP_RULE_NONE;
    }

    const normalized = String(value).trim();
    if (normalized === 'excluded') return DATA_GAP_RULE_EXCLUSION;
    if (
        normalized === DATA_GAP_RULE_NONE ||
        normalized === DATA_GAP_RULE_25TH_PERCENTILE ||
        normalized === DATA_GAP_RULE_EXCLUSION ||
        normalized === DATA_GAP_RULE_25TH_PERCENTILE_OR_EXCLUSION
    ) {
        return normalized;
    }

    return DATA_GAP_RULE_NONE;
}

function mergeGapRules(currentRule, nextRule) {
    const current = normalizeGapRuleApplied(currentRule);
    const next = normalizeGapRuleApplied(nextRule);

    if (current === DATA_GAP_RULE_NONE) return next;
    if (next === DATA_GAP_RULE_NONE) return current;
    if (current === next) return current;
    return DATA_GAP_RULE_25TH_PERCENTILE_OR_EXCLUSION;
}

function gapRuleWasApplied(rule) {
    return normalizeGapRuleApplied(rule) !== DATA_GAP_RULE_NONE;
}

function conservativeFillMethodForGapRule(rule) {
    const normalized = normalizeGapRuleApplied(rule);
    if (normalized === DATA_GAP_RULE_25TH_PERCENTILE) return DATA_GAP_RULE_25TH_PERCENTILE;
    if (normalized === DATA_GAP_RULE_EXCLUSION) return 'excluded';
    if (normalized === DATA_GAP_RULE_25TH_PERCENTILE_OR_EXCLUSION) {
        return DATA_GAP_RULE_25TH_PERCENTILE;
    }
    return '';
}

/**
 * Apply Meter Performance Error (MPE) adjustment.
 * If MPE exceeds 2.5%, adjust the raw value upward to be conservative.
 */
function applyMpeAdjustment(rawValue, mpePct) {
    const mpe = num(mpePct);
    if (mpe > 2.5) {
        return rawValue * (1 + mpe / 100);
    }
    return rawValue;
}

/**
 * Apply the data gap rule to a device.
 * If gap < 50%, use 25th percentile of available data.
 * If gap >= 50%, exclude the device entirely.
 * Returns { value, excluded, gap_rule_applied }.
 */
function applyGapRule(gapPct, deviceData, allDevicesData) {
    const gap = num(gapPct);
    if (gap >= 50) {
        return { value: 0, excluded: true, gap_rule_applied: DATA_GAP_RULE_EXCLUSION };
    }
    if (gap > 0 && allDevicesData && allDevicesData.length > 0) {
        const sorted = allDevicesData.slice().sort(function (a, b) { return a - b; });
        const idx = Math.max(0, Math.floor(sorted.length * 0.25) - 1);
        return {
            value: sorted[idx],
            excluded: false,
            gap_rule_applied: DATA_GAP_RULE_25TH_PERCENTILE
        };
    }
    return { value: deviceData, excluded: false, gap_rule_applied: DATA_GAP_RULE_NONE };
}

/**
 * Calculate number of users from household size and household count.
 */
function calcUsersFromHouseholdSize(hsP, householdCount) {
    const hs = num(hsP);
    const hh = num(householdCount);
    if (hs <= 0 || hh <= 0) return 0;
    return hs * hh;
}

function getActiveCaseData(inputs) {
    if (!inputs) return null;
    if (inputs.methodologyMethod === 'method_1_wbt') return inputs.case1;
    if (inputs.methodologyMethod === 'method_2_cct') return inputs.case2;
    if (inputs.methodologyMethod === 'method_3_kpt') return inputs.case3;
    return inputs.case1 || inputs.case2 || inputs.case3 || null;
}

function getMonitoredDeviceRows(inputs) {
    if (!inputs) return [];
    if (
        inputs.projectFuel === 'Electricity' &&
        typeOf(inputs.electricity?.EGp_d_y?.field0) === 'array'
    ) {
        return inputs.electricity.EGp_d_y.field0;
    }
    if (inputs.projectFuel === 'Fossil fuel') {
        return getDevices(inputs.fossilfuel);
    }
    if (inputs.projectFuel === 'Renewable fuel') {
        return getDevices(inputs.renewablefuel);
    }
    return [];
}

function getMonitoringPopulationSize(inputs) {
    const disseminatedDevices = firstNumber(
        inputs?.leakageEmission?.n_disseminated_y,
        inputs?.leakageEmission?.number_of_devices_disseminated
    );
    if (disseminatedDevices !== null && disseminatedDevices > 0) {
        return disseminatedDevices;
    }

    const rows = getMonitoredDeviceRows(inputs);
    if (inputs?.projectFuel === 'Electricity' && rows.length) {
        const uniqueDeviceIds = {};
        rows.forEach(function (row, index) {
            const deviceId = firstString(row?.device_id, row?.deviceId, 'row_' + index);
            if (deviceId) {
                uniqueDeviceIds[deviceId] = true;
            }
        });
        const uniqueCount = Object.keys(uniqueDeviceIds).length;
        if (uniqueCount > 0) return uniqueCount;
    }

    return rows.length;
}

function summarizeGapStats(inputs) {
    const rows = getMonitoredDeviceRows(inputs);
    let devicesWithGaps = 0;
    let devicesGapUnder50Pct = 0;
    let devicesGapAtOrAbove50Pct = 0;

    rows.forEach(function (row) {
        const gapPct = num(firstNumber(row?.gap_pct, row?.gapPercent, 0));
        if (gapPct > 0) {
            devicesWithGaps += 1;
        }
        if (gapPct > 0 && gapPct < 50) {
            devicesGapUnder50Pct += 1;
        }
        if (gapPct >= 50) {
            devicesGapAtOrAbove50Pct += 1;
        }
    });

    return {
        devices_with_gaps: devicesWithGaps,
        devices_gap_under_50_pct: devicesGapUnder50Pct,
        devices_gap_at_or_above_50_pct: devicesGapAtOrAbove50Pct
    };
}

function deriveOperationalDeviceCount(inputs, activityResult) {
    const totalDevices = getMonitoringPopulationSize(inputs);
    if (totalDevices <= 0) return 0;

    const explicitCoveragePct = firstNumber(
        inputs?.electricity?.ctec_population_coverage_pct,
        inputs?.fossilfuel?.ctec_population_coverage_pct,
        inputs?.renewablefuel?.ctec_population_coverage_pct
    );
    if (explicitCoveragePct !== null && explicitCoveragePct >= 0) {
        return Math.round(totalDevices * explicitCoveragePct / 100);
    }

    return Math.max(totalDevices - num(activityResult?.excluded_device_count), 0);
}

function buildUsageAndDemographicMonitoring(inputs, activityResult) {
    const activeCase = getActiveCaseData(inputs) || {};
    const cap = inputs.projectConsumptionCap || {};
    const peoplePerHousehold = firstNumber(
        cap?.people_per_household,
        activeCase?.people_per_household,
        activeCase?.hs_p,
        activeCase?.household_size_project
    );
    const householdCount = firstNumber(
        cap?.household_count,
        activeCase?.household_count,
        activeCase?.number_of_households
    );
    let nUsers = firstNumber(
        activeCase?.n_users_y,
        activeCase?.number_of_users,
        cap?.people_count
    );
    if (nUsers === null && peoplePerHousehold !== null && householdCount !== null) {
        nUsers = calcUsersFromHouseholdSize(peoplePerHousehold, householdCount);
    }

    return {
        hs_p: firstNumber(activeCase?.hs_p, peoplePerHousehold, 0),
        people_per_household: firstNumber(peoplePerHousehold, 0),
        household_count: firstNumber(householdCount, 0),
        n_users_y: firstNumber(nUsers, 0),
        operational_device_count: safeToFixed(deriveOperationalDeviceCount(inputs, activityResult), 5),
        monitoring_date: inputs.monitoringPeriod.to,
        demographic_source: firstString(
            cap?.substantiation_evidence_ref,
            cap?.substantiation_status,
            'project_consumption_cap'
        )
    };
}

// ============================================================================
// SECTION 2: INPUT LOADING
// ============================================================================

/**
 * Load and normalize all inputs from credentialSubject into the canonical
 * calculation object.
 */
function loadInputs(credentialSubject) {
    const monitoringPeriod = credentialSubject.monitoring_period;
    if (!monitoringPeriod || !monitoringPeriod.from || !monitoringPeriod.to) {
        throw new Error('monitoring_period is missing or invalid (requires from and to)');
    }

    const fromDate = new Date(monitoringPeriod.from);
    const toDate = new Date(monitoringPeriod.to);
    const differenceInTime = toDate.getTime() - fromDate.getTime();
    const daysInMonitoringPeriod = differenceInTime / (1000 * 3600 * 24);
    if (daysInMonitoringPeriod <= 0) {
        throw new Error('monitoring_period: to must be after from');
    }

    const methodologyMethod = credentialSubject.methodology_method;
    const projectFuel = credentialSubject.project_fuel;
    const leakageOption = credentialSubject.leakage_option || 'default_2pct';
    const transitionMode = credentialSubject.transition_mode || 'new_activity';

    const case1 = credentialSubject.case1 || null;
    const case2 = credentialSubject.case2 || null;
    const case3 = credentialSubject.case3 || null;

    const electricity = credentialSubject.project_emission_electricity || {};
    const fossilfuel = credentialSubject.project_emission_fossil_fuel || {};
    const renewablefuel = credentialSubject.project_emission_renewable_fuel || {};

    const leakageEmission = credentialSubject.leakage_emission || {};
    const emissionReduction = credentialSubject.emission_reduction || {};
    const projectConsumptionCap = credentialSubject.project_consumption_cap || {};

    return {
        credentialSubject: credentialSubject,
        methodologyMethod: methodologyMethod,
        projectFuel: projectFuel,
        leakageOption: leakageOption,
        transitionMode: transitionMode,
        monitoringPeriod: monitoringPeriod,
        fromDate: fromDate,
        toDate: toDate,
        daysInMonitoringPeriod: daysInMonitoringPeriod,
        case1: case1,
        case2: case2,
        case3: case3,
        electricity: electricity,
        fossilfuel: fossilfuel,
        renewablefuel: renewablefuel,
        leakageEmission: leakageEmission,
        emissionReduction: emissionReduction,
        projectConsumptionCap: projectConsumptionCap
    };
}

// ============================================================================
// SECTION 3: VALIDATION (Phase 1 - fail fast)
// ============================================================================

function validateInputs(inputs) {
    var method = inputs.methodologyMethod;
    if (
        method !== 'method_1_wbt' &&
        method !== 'method_2_cct' &&
        method !== 'method_3_kpt'
    ) {
        throw new Error(
            'methodology_method must be one of: method_1_wbt, method_2_cct, method_3_kpt. Got: ' + method
        );
    }

    if (!inputs.projectFuel) {
        throw new Error('project_fuel is required');
    }

    if (
        inputs.projectFuel !== 'Electricity' &&
        inputs.projectFuel !== 'Fossil fuel' &&
        inputs.projectFuel !== 'Renewable fuel'
    ) {
        throw new Error(
            'project_fuel must be one of: Electricity, Fossil fuel, Renewable fuel. Got: ' +
            inputs.projectFuel
        );
    }

    if (
        inputs.leakageOption !== 'default_2pct' &&
        inputs.leakageOption !== 'de_minimis'
    ) {
        throw new Error(
            'leakage_option must be one of: default_2pct, de_minimis. Got: ' +
            inputs.leakageOption
        );
    }

    if (
        inputs.transitionMode !== 'new_activity' &&
        inputs.transitionMode !== 'mid_cp_transition' &&
        inputs.transitionMode !== 'cpr_renewal'
    ) {
        throw new Error(
            'transition_mode must be one of: new_activity, mid_cp_transition, cpr_renewal. Got: ' +
            inputs.transitionMode
        );
    }

    if (
        inputs.leakageOption === 'de_minimis' &&
        !firstString(
            inputs.leakageEmission?.de_minimis_justification,
            inputs.leakageEmission?.de_minimis_evidence_summary
        )
    ) {
        throw new Error(
            'de_minimis leakage option requires de_minimis_justification or de_minimis_evidence_summary'
        );
    }

    if (method === 'method_1_wbt') {
        if (!inputs.case1) {
            throw new Error('case1 is required for method_1_wbt');
        }
        if (
            !inputs.case1.baseline_emission_case_common_values ||
            !inputs.case1.baseline_emission_case_common_values.length
        ) {
            throw new Error('case1.baseline_emission_case_common_values is required for method_1_wbt');
        }
    }

    if (method === 'method_2_cct') {
        if (!inputs.case2) {
            throw new Error('case2 is required for method_2_cct');
        }
        if (
            !inputs.case2.baseline_emission_case_common_values ||
            !inputs.case2.baseline_emission_case_common_values.length
        ) {
            throw new Error('case2.baseline_emission_case_common_values is required for method_2_cct');
        }
    }

    if (method === 'method_3_kpt') {
        if (!inputs.case3) {
            throw new Error('case3 is required for method_3_kpt');
        }
        if (!inputs.case3.baseline_kpt_rows || !inputs.case3.baseline_kpt_rows.length) {
            throw new Error('case3.baseline_kpt_rows is required for method_3_kpt');
        }
    }

    if (inputs.projectFuel === 'Fossil fuel') {
        validateFuelBranch(inputs.fossilfuel, 'project_emission_fossil_fuel');
    } else if (inputs.projectFuel === 'Renewable fuel') {
        validateFuelBranch(inputs.renewablefuel, 'project_emission_renewable_fuel');
    } else if (inputs.projectFuel === 'Electricity') {
        if (firstNumber(inputs.electricity?.EFel_y) === null) {
            throw new Error('project_emission_electricity.EFel_y is required for Electricity projects');
        }
        if (firstNumber(inputs.electricity?.TDL_j_y) === null) {
            throw new Error('project_emission_electricity.TDL_j_y is required for Electricity projects');
        }
        if (
            firstNumber(inputs.electricity?.EGp_d_y) === null &&
            typeOf(inputs.electricity?.EGp_d_y?.field0) !== 'array'
        ) {
            throw new Error('project_emission_electricity.EGp_d_y or EGp_d_y.field0 is required for Electricity projects');
        }
    }

    inputs.performanceMonitoringAssessment = assessPerformanceMonitoringCadence(inputs);
}

// ============================================================================
// SECTION 4: BASELINE CALCULATIONS (Phase 3)
// ============================================================================

/**
 * Extract common baseline arrays from the common_values rows.
 */
function extractCommonBaselineArrays(commonValues) {
    var dailyFuelUsageArray = commonValues.map(function (v) {
        return firstNumber(
            v?.dailyfuelUsageKg,
            v?.daily_fuel_usage_kg,
            v?.fuel_usage_kg_per_day,
            0
        );
    });

    var co2WithFnrb = commonValues.map(function (v) {
        var efCo2 = firstNumber(
            v?.ef_b_i_co2,
            v?.co2EmissionFactorTco2PerTJ_EFb_fuel,
            0
        );
        var fnrb = firstNumber(
            v?.fnrb_i_y,
            v?.nonRenewabilityStatusWoodyBiomass_fNRBi_y,
            1
        );
        var ncv = firstNumber(
            v?.ncv_b_i,
            v?.netCalorificValueTJPerTonne_NCVb_fuel,
            1
        );
        if (usesFnrb(v)) {
            return efCo2 * fnrb * ncv;
        }
        return efCo2 * ncv;
    });

    var nonCo2 = commonValues.map(function (v) {
        return firstNumber(
            v?.ef_b_i_non_co2,
            v?.Nonco2EmissionFactorTco2PerTJ_EFb_fuel,
            0
        ) * firstNumber(
            v?.ncv_b_i,
            v?.netCalorificValueTJPerTonne_NCVb_fuel,
            1
        );
    });

    var upstream = commonValues.map(function (v) {
        return firstNumber(
            v?.uef_b_i,
            0
        ) * firstNumber(
            v?.ncv_b_i,
            v?.netCalorificValueTJPerTonne_NCVb_fuel,
            1
        );
    });

    var ncvArray = commonValues.map(function (v) {
        return firstNumber(
            v?.ncv_b_i,
            v?.netCalorificValueTJPerTonne_NCVb_fuel,
            0
        );
    });

    var efficiencyArray = commonValues.map(function (v) {
        return firstNumber(
            v?.eta_b_i_j_mean,
            v?.efficiency_of_fuel_eta_b_i_j,
            0
        );
    });

    var efficiencyUb90Array = commonValues.map(function (v) {
        return firstNumber(
            v?.eta_b_i_j_ub90,
            v?.eta_b_i_j_mean,
            v?.efficiency_of_fuel_eta_b_i_j,
            0
        );
    });

    var proportionArray = commonValues.map(function (v) {
        return firstNumber(
            v?.prop_i_j,
            v?.proportion_of_cooking_fuel,
            0
        );
    });

    var specEnergyArray = commonValues.map(function (v) {
        return firstNumber(
            v?.sc_b_j_mean,
            v?.specific_energy_consumption_for_device,
            0
        );
    });

    return {
        dailyFuelUsage: dailyFuelUsageArray,
        co2WithFnrb: co2WithFnrb,
        nonCo2: nonCo2,
        upstream: upstream,
        ncv: ncvArray,
        efficiency: efficiencyArray,
        efficiencyUb90: efficiencyUb90Array,
        proportion: proportionArray,
        specEnergy: specEnergyArray
    };
}

/**
 * Compute combined EF array (CO2 with fNRB + non-CO2) per baseline fuel row.
 */
function combinedEfArray(ba) {
    return SumArrays(SumArrays(ba.co2WithFnrb, ba.nonCo2), ba.upstream || []);
}

/**
 * Common cap -> DAF -> BAU pipeline applied after initial baseline computation.
 * Returns: { be_unadj_y, egb_back_calc_y, be_unc_y, be_adj_y, bau_y, be_y, cap_applied, daf_applied }
 */
function applyCapDafBau(beUnadjY, inputs, caseData) {
    var cap_applied = false;
    var daf_applied = false;

    // Back-calculate baseline energy consumption
    var pCap = firstNumber(
        caseData?.p_cap,
        caseData?.consumption_cap_per_person_per_year
    );
    var nUsersY = firstNumber(caseData?.n_users_y);

    // If household-size approach provided, compute N_users_y
    if (nUsersY === null) {
        var hsP = firstNumber(
            caseData?.household_size_project,
            caseData?.hs_p
        );
        var hhCount = firstNumber(
            caseData?.household_count,
            caseData?.number_of_households
        );
        if (hsP !== null && hhCount !== null) {
            nUsersY = calcUsersFromHouseholdSize(hsP, hhCount);
        }
    }

    // EFb for back-calculation: use the combined weighted emission factor
    var efbForBackCalc = firstNumber(
        caseData?.efb_for_back_calc,
        caseData?.EFb_useful,
        caseData?.EFb_input,
        caseData?.efb_useful_adj
    );

    var egbBackCalcY = 0;
    if (efbForBackCalc && efbForBackCalc > 0) {
        egbBackCalcY = beUnadjY / efbForBackCalc;
    }

    // Apply consumption cap
    var beUncY = beUnadjY;
    var egbAdj = egbBackCalcY;

    if (pCap !== null && nUsersY !== null && nUsersY > 0 && pCap > 0) {
        var capThreshold = pCap * nUsersY;
        if (egbBackCalcY > capThreshold) {
            egbAdj = capThreshold;
            cap_applied = true;
            if (efbForBackCalc && efbForBackCalc > 0) {
                beUncY = egbAdj * efbForBackCalc;
            } else {
                beUncY = beUnadjY * (capThreshold / egbBackCalcY);
            }
            debug('Cap applied: egb_back_calc_y=' + safeToFixed(egbBackCalcY) +
                ' > cap_threshold=' + safeToFixed(capThreshold) +
                ', be_unc_y adjusted to ' + safeToFixed(beUncY));
        }
    }

    // Apply DAF (Discount for Aggregate Factors)
    var dafNetZero = firstNumber(
        caseData?.daf_net_zero,
        caseData?.discount_aggregate_factor,
        0
    );
    var beAdjY = beUncY;
    if (dafNetZero > 0) {
        beAdjY = beUncY * (1 - dafNetZero);
        daf_applied = true;
        debug('DAF applied: daf_net_zero=' + dafNetZero + ', be_adj_y=' + safeToFixed(beAdjY));
    }

    // BAU comparison: BE_y = MIN(BE_adj, BAU_y)
    var bauY = firstNumber(caseData?.bau_y, caseData?.business_as_usual_emissions);
    var beY = beAdjY;
    if (bauY !== null && bauY >= 0) {
        beY = Math.min(beAdjY, bauY);
        if (beY < beAdjY) {
            debug('BAU binding: be_adj_y=' + safeToFixed(beAdjY) + ' capped to bau_y=' + safeToFixed(bauY));
        }
    } else {
        bauY = beAdjY;
    }

    return {
        be_unadj_y: beUnadjY,
        egb_back_calc_y: egbBackCalcY,
        egb_adj: egbAdj,
        be_unc_y: beUncY,
        be_adj_y: beAdjY,
        bau_y: bauY,
        be_y: beY,
        cap_applied: cap_applied,
        daf_applied: daf_applied
    };
}

/**
 * Method 1 (WBT) Baseline Calculation
 *
 * EFb,useful = SUM(prop_i,j * (EFb_CO2_i * fNRB_i * NCV_i + EFb_nonCO2_i * NCV_i)) /
 *              SUM(prop_i,j * eta_b_i_j * NCV_i * dailyFuelUsage_i) * SUM(dailyFuelUsage_i * NCV_i * eta_b_i_j * prop_i_j)
 *
 * With 90/10 uncertainty: if precision not met, use eta_b_UB90 instead of mean.
 * BE_unadj = EFb_useful * EGp_useful_y
 * Then apply cap -> DAF -> BAU pipeline.
 */
function calcBaselineMethod1(inputs) {
    var case1 = inputs.case1;
    var commonValues = case1.baseline_emission_case_common_values;
    var ba = extractCommonBaselineArrays(commonValues);

    // 90/10 uncertainty: check if precision is met
    var precisionMet = firstBoolean(
        case1?.baseline_precision_met,
        case1?.nine_zero_ten_precision_met,
        true
    );

    var effToUse = precisionMet ? ba.efficiency : ba.efficiencyUb90;

    // EFb,useful: weighted emission factor per unit useful energy
    // Numerator: SUM(prop_i * (EFb_CO2_i * fNRB_i * NCV_i + EFb_nonCO2_i * NCV_i) * dailyFuelUsage_i)
    var efCombined = combinedEfArray(ba);
    var numerator = SumProduct(ba.dailyFuelUsage, efCombined, ba.proportion);

    // Denominator: SUM(prop_i * dailyFuelUsage_i * NCV_i * eta_b_i_j)
    var denominator = SumProduct(ba.dailyFuelUsage, ba.ncv, effToUse, ba.proportion);

    if (denominator === 0) {
        throw new Error('Method 1 baseline: denominator is zero (check NCV, efficiency, proportion, dailyFuelUsage)');
    }

    var efbUseful = numerator / denominator;

    // Calculate EGp,useful,y (project useful energy)
    var egpUsefulY = 0;
    if (inputs.projectFuel === 'Electricity') {
        var elec = inputs.electricity;
        var convFactor = num(elec.mwhToTjConversionFactor_electricity);
        var eta = normalizeEfficiency(elec.energy_efficiency_pd_ηp_d_y);
        var egpdy = num(elec.EGp_d_y);
        egpUsefulY = egpdy * convFactor * eta;
    } else if (inputs.projectFuel === 'Renewable fuel') {
        egpUsefulY = getFuelProjectUsefulEnergy(inputs.renewablefuel);
    } else {
        egpUsefulY = getFuelProjectUsefulEnergy(inputs.fossilfuel);
    }

    // BE_unadj = EFb_useful * EGp_useful_y
    var beUnadjY = efbUseful * egpUsefulY;

    // Store efb for back-calculation
    case1.EFb_useful = safeToFixed(efbUseful, 7);
    case1.EGp_useful_y = safeToFixed(egpUsefulY, 7);
    case1.efb_for_back_calc = efbUseful;

    // Apply cap -> DAF -> BAU
    var pipeline = applyCapDafBau(beUnadjY, inputs, case1);

    case1.be_unadj_y = safeToFixed(pipeline.be_unadj_y, 7);
    case1.egb_back_calc_y = safeToFixed(pipeline.egb_back_calc_y, 7);
    case1.egb_adj = safeToFixed(pipeline.egb_adj, 7);
    case1.be_unc_y = safeToFixed(pipeline.be_unc_y, 7);
    case1.be_adj_y = safeToFixed(pipeline.be_adj_y, 7);
    case1.bau_y = safeToFixed(pipeline.bau_y, 7);
    case1.BE_y = safeToFixed(pipeline.be_y, 7);
    case1.cap_applied = pipeline.cap_applied;

    return {
        be_unadj_y: pipeline.be_unadj_y,
        egb_back_calc_y: pipeline.egb_back_calc_y,
        be_unc_y: pipeline.be_unc_y,
        be_adj_y: pipeline.be_adj_y,
        bau_y: pipeline.bau_y,
        be_y: pipeline.be_y,
        cap_applied: pipeline.cap_applied,
        daf_applied: pipeline.daf_applied,
        efb_useful: efbUseful,
        egp_useful_y: egpUsefulY
    };
}

/**
 * Method 2 (CCT) Baseline Calculation
 *
 * SC_b = weighted baseline specific consumption
 * SC_p = project specific consumption
 * RSC_stat = SC_b / SC_p (with 90/10: use lower bound if precision not met)
 * EFb,input = weighted baseline emission factor per unit input energy
 * BE_unadj = EGp_d_y * RSC_stat * conversion * EFb_input
 * Then apply cap -> DAF -> BAU pipeline.
 */
function calcBaselineMethod2(inputs) {
    var case2 = inputs.case2;
    var commonValues = case2.baseline_emission_case_common_values;
    var ba = extractCommonBaselineArrays(commonValues);

    // SC_b: baseline specific consumption (weighted)
    var scBMean = firstNumber(case2?.sc_b_mean);
    if (scBMean === null) {
        // Derive from common values if explicit value not provided
        if (ba.specEnergy.length > 0 && ba.specEnergy.some(function (v) { return v > 0; })) {
            scBMean = SumProduct(ba.proportion, ba.specEnergy) / 1000;
        } else {
            var numHh = firstNumber(case2?.no_of_people_hh_case2, 1);
            var specArray = commonValues.map(function (v) {
                return num(v.dailyfuelUsageKg) / 1000 / (inputs.daysInMonitoringPeriod * numHh);
            });
            scBMean = SumProduct(ba.proportion, specArray);
        }
    }

    // SC_p: project specific consumption
    var scPMean = firstNumber(
        case2?.sc_p_mean,
        case2?.specificEnergyConsumptionPerPerson_case2,
        case2?.SCp
    );
    if (scPMean === null || scPMean === 0) {
        throw new Error('Method 2: project specific consumption (sc_p / SCp) is required and must be non-zero');
    }

    // RSC_stat = SC_b / SC_p
    // 90/10: if precision not met, use lower-bound ratio
    var precisionMet = firstBoolean(
        case2?.sc_ratio_precision_met,
        case2?.nine_zero_ten_precision_met,
        true
    );

    var rscStat;
    if (precisionMet) {
        rscStat = scBMean / scPMean;
    } else {
        var rscLb90 = firstNumber(case2?.sc_ratio_lb90);
        if (rscLb90 !== null) {
            rscStat = rscLb90;
            debug('Method 2: 90/10 precision not met, using sc_ratio_lb90=' + rscLb90);
        } else {
            rscStat = scBMean / scPMean;
            debug('Method 2: 90/10 precision not met but no lb90 provided, using mean ratio');
        }
    }

    // EFb,input: weighted baseline emission factor per unit input energy
    var efCombined = combinedEfArray(ba);
    var efbNumerator = SumProduct(ba.dailyFuelUsage, efCombined);
    var efbDenominator = SumProduct(ba.dailyFuelUsage, ba.ncv);

    if (efbDenominator === 0) {
        throw new Error('Method 2 baseline: EFb_input denominator is zero');
    }

    var efbInput = efbNumerator / efbDenominator;

    // EGp_d_y: project energy delivered
    var egpDY = 0;
    var conversionFactor = firstNumber(case2?.mwhToTjConversionFactor_case2, 1);

    if (inputs.projectFuel === 'Electricity') {
        var elec = inputs.electricity;
        if (typeOf(elec?.EGp_d_y?.field0) === 'array') {
            egpDY = elec.EGp_d_y.field0.reduce(function (acc, device) {
                return acc + num(device.eg_p_d_y);
            }, 0);
        } else {
            egpDY = num(elec.EGp_d_y);
            if (elec.no_of_days_per_year) {
                egpDY = (egpDY / 1000) * num(elec.no_of_days_per_year);
            }
        }
    } else {
        var numHh2 = firstNumber(case2?.no_of_people_hh_case2, 1);
        egpDY = (scPMean * numHh2 * 3 * 365) / 3.6;
    }

    // BE_unadj = EGp_d_y * RSC_stat * conversion * EFb_input
    var beUnadjY = egpDY * rscStat * conversionFactor * efbInput;

    case2.EFb_input = safeToFixed(efbInput, 7);
    case2.sc_b_mean = safeToFixed(scBMean, 7);
    case2.rsc_stat = safeToFixed(rscStat, 7);
    case2.EGp_d_y = egpDY;
    case2.baselineSpecificEnergyPerTest = safeToFixed(scBMean, 7);
    case2.efb_for_back_calc = efbInput;

    // Apply cap -> DAF -> BAU
    var pipeline = applyCapDafBau(beUnadjY, inputs, case2);

    case2.be_unadj_y = safeToFixed(pipeline.be_unadj_y, 7);
    case2.egb_back_calc_y = safeToFixed(pipeline.egb_back_calc_y, 7);
    case2.egb_adj = safeToFixed(pipeline.egb_adj, 7);
    case2.be_unc_y = safeToFixed(pipeline.be_unc_y, 7);
    case2.be_adj_y = safeToFixed(pipeline.be_adj_y, 7);
    case2.bau_y = safeToFixed(pipeline.bau_y, 7);
    case2.BE_y = safeToFixed(pipeline.be_y, 7);
    case2.cap_applied = pipeline.cap_applied;

    return {
        be_unadj_y: pipeline.be_unadj_y,
        egb_back_calc_y: pipeline.egb_back_calc_y,
        be_unc_y: pipeline.be_unc_y,
        be_adj_y: pipeline.be_adj_y,
        bau_y: pipeline.bau_y,
        be_y: pipeline.be_y,
        cap_applied: pipeline.cap_applied,
        daf_applied: pipeline.daf_applied,
        efb_input: efbInput,
        rsc_stat: rscStat
    };
}

/**
 * Method 3 (KPT) Baseline Calculation
 *
 * Uses baseline_kpt_rows and project_kpt_summary.
 * 90/10: use EC_b_KPT_LB90 if precision not met.
 * Calculate ER_b_unadj from KPT ratio.
 * Then apply cap -> DAF -> BAU pipeline.
 */
function calcBaselineMethod3(inputs) {
    var case3 = inputs.case3;
    var kptRows = case3.baseline_kpt_rows;
    var projectKpt = case3.project_kpt_summary || {};

    // 90/10 uncertainty: check if precision is met
    var precisionMet = firstBoolean(
        case3?.ec_b_kpt_precision_met,
        case3?.nine_zero_ten_precision_met,
        true
    );

    // EC_b,KPT: baseline energy consumption from KPT
    // Aggregate across all baseline KPT rows
    var ecBKptMean = 0;
    var ecBKptLb90 = 0;
    var totalBaselineProportion = 0;

    kptRows.forEach(function (row) {
        var proportion = firstNumber(
            row?.prop_i,
            row?.prop_i_j,
            row?.proportion,
            1
        );
        var meanVal = firstNumber(
            row?.ec_b_kpt_i_mean,
            row?.baseline_kpt_consumption_mean,
            0
        );
        var lb90Val = firstNumber(
            row?.ec_b_kpt_i_lb90,
            row?.baseline_kpt_consumption_lb90,
            meanVal
        );
        var ncv = firstNumber(
            row?.ncv_b_i,
            row?.netCalorificValueTJPerTonne_NCVb_fuel,
            row?.ncv_b,
            1
        );

        ecBKptMean += proportion * meanVal * ncv;
        ecBKptLb90 += proportion * lb90Val * ncv;
        totalBaselineProportion += proportion;
    });

    // Use LB90 if precision not met
    var ecBKpt;
    if (precisionMet) {
        ecBKpt = ecBKptMean;
    } else {
        ecBKpt = ecBKptLb90;
        case3.ec_b_kpt_lb90_used = true;
        debug('Method 3: 90/10 precision not met, using EC_b_KPT_LB90');
    }

    // EC_p,KPT: project energy consumption from KPT
    var ecPKpt = firstNumber(
        projectKpt?.ec_p_kpt_mean,
        projectKpt?.ec_p_kpt,
        projectKpt?.project_kpt_consumption,
        case3?.project_kpt_consumption
    );
    if (ecPKpt === null || ecPKpt === 0) {
        throw new Error('Method 3: project KPT consumption (ec_p_kpt) is required and must be non-zero');
    }

    // Baseline emission factor for KPT rows
    var efbNumerator = 0;
    var efbDenominator = 0;
    kptRows.forEach(function (row) {
        var ncv = firstNumber(
            row?.ncv_b_i,
            row?.netCalorificValueTJPerTonne_NCVb_fuel,
            row?.ncv_b,
            1
        );
        var weight = firstNumber(
            row?.prop_i,
            row?.prop_i_j,
            row?.dailyfuelUsageKg,
            row?.fuel_usage_kg,
            1
        );
        var fnrb = usesFnrb(row) ? firstNumber(
            row?.fnrb_i_y,
            row?.nonRenewabilityStatusWoodyBiomass_fNRBi_y,
            1
        ) : 1;
        var efCo2 = firstNumber(
            row?.ef_b_i_co2,
            row?.co2EmissionFactorTco2PerTJ_EFb_fuel,
            0
        );
        var efNonCo2 = firstNumber(
            row?.ef_b_i_non_co2,
            row?.Nonco2EmissionFactorTco2PerTJ_EFb_fuel,
            0
        );
        var uef = firstNumber(row?.uef_b_i, 0);

        efbNumerator += weight * (efCo2 * fnrb * ncv + efNonCo2 * ncv + uef * ncv);
        efbDenominator += weight * ncv;
    });

    var efbKpt = efbDenominator > 0 ? efbNumerator / efbDenominator : 0;

    // ER_b_unadj: baseline emission reduction (unadjusted) from KPT ratio
    // BE_unadj = (EC_b_KPT - EC_p_KPT) * EFb * N_users or equivalent
    var erBUnadj = (ecBKpt - ecPKpt) * efbKpt;
    if (erBUnadj < 0) erBUnadj = 0;

    // Scale by number of users if available
    var nUsersY = firstNumber(case3?.n_users_y, case3?.number_of_users);
    if (nUsersY !== null && nUsersY > 0) {
        erBUnadj = erBUnadj * nUsersY;
    }

    var beUnadjY = erBUnadj;

    case3.er_b_unadj = safeToFixed(erBUnadj, 7);
    case3.efb_for_back_calc = efbKpt;

    // Apply cap -> DAF -> BAU
    var pipeline = applyCapDafBau(beUnadjY, inputs, case3);

    case3.be_unadj_y = safeToFixed(pipeline.be_unadj_y, 7);
    case3.egb_back_calc_y = safeToFixed(pipeline.egb_back_calc_y, 7);
    case3.egb_adj = safeToFixed(pipeline.egb_adj, 7);
    case3.be_unc_y = safeToFixed(pipeline.be_unc_y, 7);
    case3.be_adj_y = safeToFixed(pipeline.be_adj_y, 7);
    case3.bau_y = safeToFixed(pipeline.bau_y, 7);
    case3.be_y = safeToFixed(pipeline.be_y, 7);
    case3.cap_applied = pipeline.cap_applied;

    return {
        be_unadj_y: pipeline.be_unadj_y,
        egb_back_calc_y: pipeline.egb_back_calc_y,
        be_unc_y: pipeline.be_unc_y,
        be_adj_y: pipeline.be_adj_y,
        bau_y: pipeline.bau_y,
        be_y: pipeline.be_y,
        cap_applied: pipeline.cap_applied,
        daf_applied: pipeline.daf_applied,
        efb_kpt: efbKpt,
        er_b_unadj: erBUnadj
    };
}

// ============================================================================
// SECTION 5: ACTIVITY EMISSIONS (Phase 4)
// ============================================================================

/**
 * Useful project energy from fuel devices:
 * EGp,useful,y = SUM(Pp,d,y * NCVp,i * eta_p,d,y)
 */
function getFuelProjectUsefulEnergy(branch) {
    return getDevices(branch).reduce(function (acc, device) {
        return acc + num(getDeviceFuelProfile(device, branch).usefulEnergy);
    }, 0);
}

/**
 * Fuel project emissions:
 * PE_y = SUM(Pp,d,y * NCVp,i * EFp,i)
 */
function getFuelProjectEmissions(branch) {
    return getDevices(branch).reduce(function (acc, device) {
        const profile = getDeviceFuelProfile(device, branch);
        return acc + num(profile.rawInput) * num(profile.efpInput);
    }, 0);
}

/**
 * Calculate electric activity emissions.
 * AE_elec = EGp_d_y * EFel_y * (1 + TDL), with MPE adjustment.
 */
function calcElectricActivityEmissions(inputs) {
    var elec = inputs.electricity;
    var efElY = num(elec.EFel_y);
    var tdl = num(elec.TDL_j_y);
    var mpePct = firstNumber(elec?.meter_mpe_pct, 0);
    var mpeApplied = false;
    var gapRuleApplied = DATA_GAP_RULE_NONE;
    var excludedDeviceCount = 0;

    var egpDY = 0;
    if (typeOf(elec?.EGp_d_y?.field0) === 'array') {
        var allDeviceValues = elec.EGp_d_y.field0.map(function (device) {
            return num(device.eg_p_d_y);
        }).filter(function (value) {
            return value > 0;
        });

        egpDY = elec.EGp_d_y.field0.reduce(function (acc, device) {
            var rawDeviceValue = num(device.eg_p_d_y);
            var gapResult = applyGapRule(device.gap_pct, rawDeviceValue, allDeviceValues);
            if (gapResult.excluded) {
                excludedDeviceCount += 1;
            }
            gapRuleApplied = mergeGapRules(gapRuleApplied, gapResult.gap_rule_applied);
            return acc + num(gapResult.value);
        }, 0);
    } else {
        egpDY = num(elec.EGp_d_y);
    }

    // Apply MPE adjustment to raw metered energy
    var egpRaw = egpDY;
    var egpAdj = applyMpeAdjustment(egpDY, mpePct);
    if (egpAdj !== egpRaw) {
        mpeApplied = true;
        debug('MPE adjustment applied to electricity: raw=' + safeToFixed(egpRaw) +
            ' adj=' + safeToFixed(egpAdj) + ' mpe_pct=' + mpePct);
    }

    var aeElec = egpAdj * efElY * (1 + tdl);

    elec.egp_input_y_raw = safeToFixed(egpRaw, 7);
    elec.egp_input_y_adj = safeToFixed(egpAdj, 7);
    elec.ae_elec_y = safeToFixed(aeElec, 7);
    elec.gap_rule_applied = gapRuleApplied;
    elec.excluded_device_count = excludedDeviceCount;
    if (
        typeOf(elec?.EGp_d_y?.field0) === 'array' &&
        elec.EGp_d_y.field0.length > 0 &&
        firstNumber(elec?.ctec_population_coverage_pct) === null
    ) {
        elec.ctec_population_coverage_pct = safeToFixed(
            ((elec.EGp_d_y.field0.length - excludedDeviceCount) / elec.EGp_d_y.field0.length) * 100,
            5
        );
    }

    return {
        ae_elec: aeElec,
        egp_raw: egpRaw,
        egp_adj: egpAdj,
        mpe_applied: mpeApplied,
        gap_rule_applied: gapRuleApplied,
        excluded_device_count: excludedDeviceCount
    };
}

/**
 * Calculate fuel activity emission factor (EFp,input) for a fuel branch.
 * EFp,input = SUM per device of: Pp_d_y * NCVp_i * (EFp_CO2 + EFp_non_CO2 + UEF_p)
 *             / SUM per device of: Pp_d_y * NCVp_i
 *
 * If fossil fuel, apply Section 8.4.3 constraint: use EFb_input if EFp > EFb.
 */
function calcFuelActivityFactor(inputs, branch, branchName, efbInput) {
    var devices = getDevices(branch);
    if (!devices.length) return { efp_input: 0, ae_fuel: 0, constraint_applied: false };

    var numerator = 0;
    var denominator = 0;
    var totalAeFuel = 0;
    var totalRawInput = 0;
    var totalAdjInput = 0;
    var mpeApplied = false;
    var gapRuleApplied = DATA_GAP_RULE_NONE;
    var excludedDeviceCount = 0;
    var allDeviceInputs = devices.map(function (device) {
        return num(getDeviceFuelProfile(device, branch).rawInput);
    }).filter(function (value) {
        return value > 0;
    });

    devices.forEach(function (device) {
        var profile = getDeviceFuelProfile(device, branch);
        var rawInput = num(profile.rawInput);
        var gapResult = applyGapRule(getDeviceGapPct(device, branch), rawInput, allDeviceInputs);
        var gapAdjustedInput = num(gapResult.value);
        var adjInput = applyMpeAdjustment(
            gapAdjustedInput,
            getDeviceMeterMpePct(device, branch)
        );
        var totalEf = profile.efpInput;

        if (gapResult.excluded) {
            excludedDeviceCount += 1;
        }
        gapRuleApplied = mergeGapRules(gapRuleApplied, gapResult.gap_rule_applied);
        if (adjInput !== gapAdjustedInput) {
            mpeApplied = true;
        }

        totalRawInput += rawInput;
        totalAdjInput += adjInput;
        numerator += adjInput * totalEf;
        denominator += adjInput;
        totalAeFuel += adjInput * totalEf;

        device.efp_input = safeToFixed(totalEf, 7);
        device.egp_input_raw = safeToFixed(rawInput, 7);
        device.egp_input_adj = safeToFixed(adjInput, 7);
        device.project_device_fuel_rows_used = profile.hasFuelRows;
        device.project_device_fuel_row_count = profile.rows.length;
        device.project_device_fuel_share_sum = safeToFixed(profile.shareSum, 7);
    });

    var efpInput = denominator > 0 ? numerator / denominator : 0;
    var constraintApplied = false;

    // Section 8.4.3: if fossil fuel and EFp > EFb, use EFb
    if (branchName === 'fossil_fuel' && efbInput !== null && efbInput > 0) {
        if (efpInput > efbInput) {
            debug('Fossil-fuel efficiency constraint: EFp_input=' + safeToFixed(efpInput) +
                ' > EFb_input=' + safeToFixed(efbInput) + ', using EFb_input');
            efpInput = efbInput;
            constraintApplied = true;
            // Recalculate total AE with constrained factor
            totalAeFuel = 0;
            devices.forEach(function (device) {
                var rawInput = num(getDeviceFuelProfile(device, branch).rawInput);
                var gapResult = applyGapRule(getDeviceGapPct(device, branch), rawInput, allDeviceInputs);
                var adjInput = applyMpeAdjustment(
                    num(gapResult.value),
                    getDeviceMeterMpePct(device, branch)
                );
                totalAeFuel += adjInput * efpInput;
            });
        }
    }

    branch.efp_input = safeToFixed(efpInput, 7);
    branch.ae_y = safeToFixed(totalAeFuel, 7);
    branch.egp_input_fuel_y_raw = safeToFixed(totalRawInput, 7);
    branch.egp_input_fuel_y_adj = safeToFixed(totalAdjInput, 7);
    branch.gap_rule_applied = gapRuleApplied;
    branch.excluded_device_count = excludedDeviceCount;
    if (firstNumber(branch?.ctec_population_coverage_pct) === null) {
        branch.ctec_population_coverage_pct = devices.length > 0
            ? safeToFixed(((devices.length - excludedDeviceCount) / devices.length) * 100, 5)
            : 0;
    }
    if (constraintApplied) {
        branch.baseline_factor_constraint_applied = true;
        branch.baseline_factor_used_for_constraint = safeToFixed(efbInput, 7);
    }

    return {
        efp_input: efpInput,
        ae_fuel: totalAeFuel,
        constraint_applied: constraintApplied,
        mpe_applied: mpeApplied,
        gap_rule_applied: gapRuleApplied,
        excluded_device_count: excludedDeviceCount
    };
}

/**
 * Method 3 project emissions quotient.
 * For Method 3, project emissions are derived from the KPT project consumption
 * and the project emission factor.
 */
function calcMethod3ProjectQuotient(inputs) {
    var case3 = inputs.case3;
    var projectKpt = case3?.project_kpt_summary || {};
    var projectPrecisionMet = firstBoolean(
        projectKpt?.project_kpt_precision_met,
        case3?.project_kpt_precision_met,
        true
    );

    var ecPKpt = projectPrecisionMet
        ? firstNumber(
            projectKpt?.ec_p_kpt_mean,
            projectKpt?.ec_p_kpt,
            projectKpt?.project_kpt_consumption,
            case3?.project_kpt_consumption
        )
        : firstNumber(
            projectKpt?.ec_p_kpt_ub90,
            projectKpt?.ec_p_kpt_mean,
            projectKpt?.ec_p_kpt,
            projectKpt?.project_kpt_consumption,
            case3?.project_kpt_consumption
        );
    if (ecPKpt === null) ecPKpt = 0;

    // Project emission factor from KPT
    var efpKpt = firstNumber(
        projectKpt?.ef_p_kpt,
        projectKpt?.project_emission_factor,
        case3?.ef_p_kpt,
        inputs?.fossilfuel?.projectFuelEmissionFactorTco2PerTJ_EFp_i,
        inputs?.fossilfuel?.EFp_i,
        inputs?.fossilfuel?.efp_input,
        inputs?.fossilfuel?.device_info?.devices?.[0]?.projectFuelEmissionFactorTco2PerTJ_EFp_i,
        inputs?.fossilfuel?.device_info?.devices?.[0]?.EFp_i,
        inputs?.renewablefuel?.projectFuelEmissionFactorTco2PerTJ_EFp_i,
        inputs?.renewablefuel?.EFp_i,
        inputs?.renewablefuel?.efp_input,
        inputs?.renewablefuel?.device_info?.devices?.[0]?.projectFuelEmissionFactorTco2PerTJ_EFp_i,
        inputs?.renewablefuel?.device_info?.devices?.[0]?.EFp_i,
        inputs?.electricity?.EFel_y,
        0
    );

    var nUsersY = firstNumber(case3?.n_users_y, case3?.number_of_users, 1);

    var aeMethod3 = ecPKpt * efpKpt * nUsersY;

    return {
        ae_method3: aeMethod3,
        ec_p_kpt: ecPKpt,
        ef_p_kpt: efpKpt
    };
}

/**
 * Calculate total activity emissions AE_y.
 * AE_y = sum of all activity emission components.
 */
function calcActivityEmissions(inputs, baselineResult) {
    var totalAE = 0;
    var mpeApplied = false;
    var constraintApplied = false;
    var gapRuleApplied = DATA_GAP_RULE_NONE;
    var excludedDeviceCount = 0;

    // Electricity component
    var elecResult = { ae_elec: 0, mpe_applied: false };
    if (inputs.projectFuel === 'Electricity') {
        elecResult = calcElectricActivityEmissions(inputs);
        totalAE += elecResult.ae_elec;
        mpeApplied = elecResult.mpe_applied;
        gapRuleApplied = mergeGapRules(gapRuleApplied, elecResult.gap_rule_applied);
        excludedDeviceCount += num(elecResult.excluded_device_count);

        // Write back to branch for output
        var convFactor = num(inputs.electricity.mwhToTjConversionFactor_electricity);
        var eta = normalizeEfficiency(inputs.electricity.energy_efficiency_pd_ηp_d_y);
        var egpUseful = elecResult.egp_adj * convFactor * eta;
        inputs.electricity.EGp_useful_y_electricity = safeToFixed(egpUseful, 7);
        inputs.electricity.egp_useful_y_adj = safeToFixed(egpUseful, 7);
        inputs.electricity.PE_y = safeToFixed(elecResult.ae_elec, 7);
    }

    // Determine the baseline EFb for constraint check
    var efbForConstraint = firstNumber(
        baselineResult?.efb_input,
        baselineResult?.efb_useful,
        baselineResult?.efb_kpt,
        null
    );

    // Fossil fuel component
    if (inputs.projectFuel === 'Fossil fuel') {
        var fossilResult = calcFuelActivityFactor(
            inputs, inputs.fossilfuel, 'fossil_fuel', efbForConstraint
        );
        totalAE += fossilResult.ae_fuel;
        constraintApplied = fossilResult.constraint_applied;
        mpeApplied = mpeApplied || fossilResult.mpe_applied;
        gapRuleApplied = mergeGapRules(gapRuleApplied, fossilResult.gap_rule_applied);
        excludedDeviceCount += num(fossilResult.excluded_device_count);

        inputs.fossilfuel.EGp_useful_y_fossil_fuel = safeToFixed(
            getFuelProjectUsefulEnergy(inputs.fossilfuel), 7
        );
        inputs.fossilfuel.PE_y = safeToFixed(fossilResult.ae_fuel, 7);
    }

    // Renewable fuel component
    if (inputs.projectFuel === 'Renewable fuel') {
        var renewResult = calcFuelActivityFactor(
            inputs, inputs.renewablefuel, 'renewable_fuel', null
        );
        totalAE += renewResult.ae_fuel;
        mpeApplied = mpeApplied || renewResult.mpe_applied;
        gapRuleApplied = mergeGapRules(gapRuleApplied, renewResult.gap_rule_applied);
        excludedDeviceCount += num(renewResult.excluded_device_count);

        inputs.renewablefuel.EGp_useful_y_renewable_fuel = safeToFixed(
            getFuelProjectUsefulEnergy(inputs.renewablefuel), 7
        );
        inputs.renewablefuel.PE_y = safeToFixed(renewResult.ae_fuel, 7);
    }

    // Method 3 project quotient path
    if (inputs.methodologyMethod === 'method_3_kpt') {
        var m3Result = calcMethod3ProjectQuotient(inputs);
        // For Method 3, the project quotient replaces fuel-based AE
        if (inputs.projectFuel !== 'Electricity') {
            totalAE = m3Result.ae_method3;
        } else {
            totalAE += m3Result.ae_method3;
        }
    }

    return {
        ae_y: totalAE,
        mpe_applied: mpeApplied,
        constraint_applied: constraintApplied,
        gap_rule_applied: gapRuleApplied,
        excluded_device_count: excludedDeviceCount
    };
}

// ============================================================================
// SECTION 6: LEAKAGE CALCULATIONS (Phase 5)
// ============================================================================

/**
 * Embodied leakage: LE_embodied = N_disseminated * 0.017 tCO2e per device.
 */
function calcEmbodiedLeakage(nDisseminated) {
    var n = num(nDisseminated);
    return n * 0.017;
}

/**
 * Market leakage.
 * If de_minimis option selected, market leakage = 0.
 * Otherwise, LE_market = (BE_y - AE_y) * 0.02.
 */
function calcMarketLeakage(beY, aeY, leakageOption) {
    if (leakageOption === 'de_minimis') {
        return 0;
    }
    var net = beY - aeY;
    if (net <= 0) return 0;
    return net * 0.02;
}

/**
 * Total leakage: LE_y = LE_embodied + LE_market.
 */
function calcTotalLeakage(embodied, market) {
    return embodied + market;
}

// ============================================================================
// SECTION 7: FINAL ER ASSEMBLY AND OUTPUT MAPPING
// ============================================================================

function calc() {
    var document = documents[0].document;
    var credentialSubject = document.credentialSubject[0];

    // ------------------------------------------------------------------
    // Load matching PDD document from sources (ex-ante parameter loading)
    // ------------------------------------------------------------------
    var pdd = findMatchingPdd(credentialSubject);

    if (pdd) {
        debug('PDD source matched for project: ' +
            (credentialSubject?.gsid ||
                credentialSubject?.gs_id ||
                credentialSubject?.project_details?.gsid ||
                credentialSubject?.project_details?.gs_id));
        // Merge ex-ante parameters from PDD if available
        if (pdd.baseline_emission_tech) {
            if (!credentialSubject.baseline_emission_tech) {
                credentialSubject.baseline_emission_tech = pdd.baseline_emission_tech;
            }
        }
        if (pdd.methodology_method && !credentialSubject.methodology_method) {
            credentialSubject.methodology_method = pdd.methodology_method;
        }
    }

    credentialSubject.baseline_emission_case =
        deriveBaselineEmissionCase(credentialSubject.methodology_method) ||
        credentialSubject.baseline_emission_case ||
        '';

    // ------------------------------------------------------------------
    // Input loading
    // ------------------------------------------------------------------
    var inputs = loadInputs(credentialSubject);

    // ------------------------------------------------------------------
    // Validation (fail fast)
    // ------------------------------------------------------------------
    validateInputs(inputs);

    var dynamicFnrbAssessment = capActiveFnrbRowsAtPrevious(inputs, pdd);
    var transitionAssessment = assessTransitionMode(inputs, pdd);
    var baselineMaterialityAssessment = assessBaselineConsistencyMateriality(inputs, pdd);

    debug('MECD v2.0 Calculator: method=' + inputs.methodologyMethod +
        ', fuel=' + inputs.projectFuel +
        ', leakage_option=' + inputs.leakageOption +
        ', transition_mode=' + inputs.transitionMode);
    if (dynamicFnrbAssessment.fnrbCappedAtPrevious) {
        debug('Dynamic fNRB: capped current value at previous value for conservativeness');
    }

    // ------------------------------------------------------------------
    // Build canonical calculation object
    // ------------------------------------------------------------------
    var canonical = {
        meta: {
            methodology_version: '2.0',
            methodology_method: inputs.methodologyMethod,
            project_fuel: inputs.projectFuel,
            monitoring_period_from: inputs.monitoringPeriod.from,
            monitoring_period_to: inputs.monitoringPeriod.to,
            days_in_monitoring_period: inputs.daysInMonitoringPeriod,
            leakage_option: inputs.leakageOption,
            transition_mode: inputs.transitionMode
        },
        inputs: {},
        baseline: {},
        activity: {},
        leakage: {},
        final: {},
        qa: {}
    };

    // ------------------------------------------------------------------
    // Phase 3: Baseline calculation (method dispatch)
    // ------------------------------------------------------------------
    var baselineResult;

    switch (inputs.methodologyMethod) {
        case 'method_1_wbt':
            debug('Dispatching Method 1 (WBT) baseline');
            baselineResult = calcBaselineMethod1(inputs);
            break;

        case 'method_2_cct':
            debug('Dispatching Method 2 (CCT) baseline');
            baselineResult = calcBaselineMethod2(inputs);
            break;

        case 'method_3_kpt':
            debug('Dispatching Method 3 (KPT) baseline');
            baselineResult = calcBaselineMethod3(inputs);
            break;
    }

    canonical.baseline = {
        be_unadj_y: baselineResult.be_unadj_y,
        be_unc_y: baselineResult.be_unc_y,
        be_adj_y: baselineResult.be_adj_y,
        bau_y: baselineResult.bau_y,
        be_y: baselineResult.be_y,
        cap_applied: baselineResult.cap_applied,
        daf_applied: baselineResult.daf_applied
    };

    var beY = baselineResult.be_y;

    debug('Baseline result: be_unadj_y=' + safeToFixed(baselineResult.be_unadj_y) +
        ', be_y=' + safeToFixed(beY) +
        ', cap_applied=' + baselineResult.cap_applied +
        ', daf_applied=' + baselineResult.daf_applied);

    // ------------------------------------------------------------------
    // Phase 4: Activity emissions
    // ------------------------------------------------------------------
    var activityResult = calcActivityEmissions(inputs, baselineResult);
    var aeY = activityResult.ae_y;

    canonical.activity = {
        ae_y: aeY,
        mpe_adjustment_applied: activityResult.mpe_applied,
        constraint_applied: activityResult.constraint_applied,
        gap_rule_applied: activityResult.gap_rule_applied
    };

    canonical.qa.transition_mode_applied = transitionAssessment.transitionModeApplied;
    canonical.qa.transition_validation_status = transitionAssessment.transitionValidationStatus;
    canonical.qa.mid_cp_pdd_values_preserved = transitionAssessment.midCpPddValuesPreserved;
    canonical.qa.cpr_reassessment_required = transitionAssessment.cprReassessmentRequired;
    canonical.qa.cpr_reassessment_completed = transitionAssessment.cprReassessmentCompleted;
    canonical.qa.performance_retest_overdue = inputs.performanceMonitoringAssessment.performanceRetestOverdue;
    canonical.qa.performance_retest_status = inputs.performanceMonitoringAssessment.performanceRetestStatus;

    debug('Activity emissions: ae_y=' + safeToFixed(aeY) +
        ', mpe_applied=' + activityResult.mpe_applied);

    // ------------------------------------------------------------------
    // Phase 5: Leakage
    // ------------------------------------------------------------------
    var leakageEmission = inputs.leakageEmission;

    var nDisseminated = firstNumber(
        leakageEmission?.n_disseminated_y,
        leakageEmission?.number_of_devices_disseminated,
        credentialSubject?.n_disseminated_y,
        0
    );

    var leEmbodied = calcEmbodiedLeakage(nDisseminated);
    var leMarket = calcMarketLeakage(beY, aeY, inputs.leakageOption);
    var leY = calcTotalLeakage(leEmbodied, leMarket);

    canonical.leakage = {
        le_embodied_y: leEmbodied,
        le_market_y: leMarket,
        le_y: leY,
        de_minimis_accepted: inputs.leakageOption === 'de_minimis'
    };

    debug('Leakage: le_embodied=' + safeToFixed(leEmbodied) +
        ', le_market=' + safeToFixed(leMarket) +
        ', le_y=' + safeToFixed(leY) +
        ', de_minimis=' + (inputs.leakageOption === 'de_minimis'));

    // ------------------------------------------------------------------
    // Final ER: ER_y = BE_y - AE_y - LE_y
    // Full precision - no Math.floor
    // ------------------------------------------------------------------
    var erY = beY - aeY - leY;

    canonical.final = {
        be_y: beY,
        ae_y: aeY,
        le_y: leY,
        er_y: erY
    };

    debug('Final ER: er_y=' + safeToFixed(erY) +
        ' = be_y(' + safeToFixed(beY) +
        ') - ae_y(' + safeToFixed(aeY) +
        ') - le_y(' + safeToFixed(leY) + ')');

    // ------------------------------------------------------------------
    // QA flags
    // ------------------------------------------------------------------
    canonical.qa = {
        cap_applied: baselineResult.cap_applied,
        daf_applied: baselineResult.daf_applied,
        mpe_adjustment_applied: activityResult.mpe_applied,
        de_minimis_leakage_accepted: inputs.leakageOption === 'de_minimis',
        fossil_fuel_constraint_applied: activityResult.constraint_applied,
        gap_rule_applied: activityResult.gap_rule_applied
    };

    var gapStats = summarizeGapStats(inputs);
    var totalDevices = getMonitoringPopulationSize(inputs);
    var totalDevicesReporting = deriveOperationalDeviceCount(inputs, activityResult);
    var ctecCoveragePct = firstNumber(
        inputs.electricity?.ctec_population_coverage_pct,
        inputs.fossilfuel?.ctec_population_coverage_pct,
        inputs.renewablefuel?.ctec_population_coverage_pct,
        totalDevices > 0
            ? safeToFixed((num(totalDevicesReporting) / totalDevices) * 100, 5)
            : 0
    );

    // ------------------------------------------------------------------
    // Output mapping: canonical object -> credentialSubject fields
    // ------------------------------------------------------------------

    // Leakage emission output
    leakageEmission.leakage_option = inputs.leakageOption;
    leakageEmission.n_disseminated_y = nDisseminated;
    leakageEmission.le_embodied_y = safeToFixed(leEmbodied, 7);
    leakageEmission.le_market_y = safeToFixed(leMarket, 7);
    leakageEmission.le_y = safeToFixed(leY, 7);
    leakageEmission.LE_y = safeToFixed(leY, 7);
    if (leakageEmission.de_minimis_justification === undefined) {
        leakageEmission.de_minimis_justification = '';
    }
    credentialSubject.leakage_emission = leakageEmission;

    // Emission reduction output (full deduction chain)
    var emissionReduction = inputs.emissionReduction;
    emissionReduction.be_unadj_y = safeToFixed(baselineResult.be_unadj_y, 7);
    emissionReduction.be_unc_y = safeToFixed(baselineResult.be_unc_y, 7);
    emissionReduction.be_adj_y = safeToFixed(baselineResult.be_adj_y, 7);
    emissionReduction.bau_y = safeToFixed(baselineResult.bau_y, 7);
    emissionReduction.be_y = safeToFixed(beY, 7);
    emissionReduction.ae_y = safeToFixed(aeY, 7);
    emissionReduction.le_embodied_y = safeToFixed(leEmbodied, 7);
    emissionReduction.le_market_y = safeToFixed(leMarket, 7);
    emissionReduction.le_y = safeToFixed(leY, 7);
    emissionReduction.er_y = safeToFixed(erY, 7);
    emissionReduction.ER_y = safeToFixed(erY, 7);

    // QA flags on emission reduction
    emissionReduction.cap_applied = baselineResult.cap_applied;
    emissionReduction.daf_applied = baselineResult.daf_applied;
    emissionReduction.mpe_adjustment_applied = activityResult.mpe_applied;
    emissionReduction.de_minimis_leakage_accepted = inputs.leakageOption === 'de_minimis';
    emissionReduction.gap_rule_applied = normalizeGapRuleApplied(activityResult.gap_rule_applied);
    emissionReduction.transition_mode_applied = transitionAssessment.transitionModeApplied;
    emissionReduction.transition_validation_status = transitionAssessment.transitionValidationStatus;
    emissionReduction.mid_cp_pdd_values_preserved = transitionAssessment.midCpPddValuesPreserved;
    emissionReduction.cpr_reassessment_required = transitionAssessment.cprReassessmentRequired;
    emissionReduction.cpr_reassessment_completed = transitionAssessment.cprReassessmentCompleted;
    emissionReduction.performance_retest_overdue = inputs.performanceMonitoringAssessment.performanceRetestOverdue;
    emissionReduction.performance_retest_status = inputs.performanceMonitoringAssessment.performanceRetestStatus;

    credentialSubject.emission_reduction = emissionReduction;

    credentialSubject.baseline_consistency_check = Object.assign({
        baseline_mix_source: pdd?.project_details?.project_title || pdd?.project_title || '',
        baseline_mix_version: pdd?.project_details?.methodology_version || pdd?.methodology_version || pdd?.pdd_version || '',
        consistency_confirmed: true,
        consistency_check_date: inputs.monitoringPeriod.to,
        consistency_notes: ''
    }, credentialSubject.baseline_consistency_check || {});
    credentialSubject.baseline_consistency_check.pdd_prop_value = safeToFixed(
        baselineMaterialityAssessment.pddPropValue,
        7
    );
    credentialSubject.baseline_consistency_check.survey_prop_value = safeToFixed(
        baselineMaterialityAssessment.surveyPropValue,
        7
    );
    credentialSubject.baseline_consistency_check.delta_pct = safeToFixed(
        baselineMaterialityAssessment.deltaPct,
        7
    );
    credentialSubject.baseline_consistency_check.materiality_threshold_pct = safeToFixed(
        baselineMaterialityAssessment.materialityThresholdPct,
        7
    );
    credentialSubject.baseline_consistency_check.recalculation_required =
        baselineMaterialityAssessment.recalculationRequired;
    credentialSubject.baseline_consistency_check.consistency_confirmed =
        !baselineMaterialityAssessment.recalculationRequired;

    var dataGapSummary = {
        total_devices: totalDevices,
        devices_with_gaps: gapStats.devices_with_gaps,
        devices_gap_under_50_pct: gapStats.devices_gap_under_50_pct,
        devices_gap_at_or_above_50_pct: gapStats.devices_gap_at_or_above_50_pct,
        devices_excluded_due_gap: activityResult.excluded_device_count,
        gap_rule_applied: normalizeGapRuleApplied(activityResult.gap_rule_applied),
        data_gap_notes: ''
    };
    if (gapRuleWasApplied(activityResult.gap_rule_applied)) {
        dataGapSummary.conservative_fill_method = conservativeFillMethodForGapRule(
            activityResult.gap_rule_applied
        );
    }
    credentialSubject.data_gap_summary = credentialSubject.data_gap_summary || dataGapSummary;

    credentialSubject.ctec_integrity_summary = credentialSubject.ctec_integrity_summary || {
        ctec_monitoring_mode: 'full_census',
        total_devices_deployed: totalDevices,
        total_devices_reporting: safeToFixed(totalDevicesReporting, 5),
        ctec_population_coverage_pct: ctecCoveragePct,
        ctec_assessment_status: activityResult.excluded_device_count > 0 ? 'under_review' : 'compliant',
        ctec_notes: ''
    };

    credentialSubject.performance_monitoring_summary =
        credentialSubject.performance_monitoring_summary || {
            performance_test_protocol: inputs.methodologyMethod === 'method_1_wbt'
                ? 'wbt'
                : inputs.methodologyMethod === 'method_2_cct'
                    ? 'cct'
                    : 'kpt',
            performance_result_summary: '',
            degradation_detected: false,
            updated_eta_p: firstNumber(inputs.case1?.eta_p_mean, inputs.electricity?.eta_p_mean, 0),
            updated_sc_p: firstNumber(inputs.case2?.sc_p_mean, 0),
            updated_kpt_p: firstNumber(inputs.case3?.project_kpt_summary?.ec_p_kpt_mean, 0)
        };
    removeInvalidDateField(credentialSubject.performance_monitoring_summary, 'last_performance_test_date');
    removeInvalidDateField(credentialSubject.performance_monitoring_summary, 'next_retest_due_date');

    var existingDynamicFnrbUpdate = credentialSubject.dynamic_fnrb_update || {};
    credentialSubject.dynamic_fnrb_update = Object.assign({}, existingDynamicFnrbUpdate, {
        fnrb_source: firstString(existingDynamicFnrbUpdate.fnrb_source, ''),
        fnrb_value_current: dynamicFnrbAssessment.fnrbValueCurrent,
        fnrb_value_previous: dynamicFnrbAssessment.fnrbValuePrevious,
        fnrb_update_date: firstString(existingDynamicFnrbUpdate.fnrb_update_date, inputs.monitoringPeriod.to),
        fnrb_update_reason: firstString(existingDynamicFnrbUpdate.fnrb_update_reason, ''),
        fnrb_capped_at_previous: dynamicFnrbAssessment.fnrbCappedAtPrevious
    });

    // Ensure case3 is written back if used
    if (inputs.methodologyMethod === 'method_3_kpt' && inputs.case3) {
        credentialSubject.case3 = inputs.case3;
    }

    cleanupCredentialSubjectForSchema(credentialSubject);
    done(adjustValues(credentialSubject));
}

calc();