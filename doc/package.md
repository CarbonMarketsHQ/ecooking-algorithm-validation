---
title: "Validating metered electric-cooking calculations"
subtitle: "A method for VVBs, with test vectors for MECD v2.0 and v2.1"
audience: "For project developers, dMRV providers, verifiers (VVBs) and crediting programmes"
status: "Version 1.0, December 2026"
repository: "https://github.com/CarbonMarketsHQ/ecooking-algorithm-validation"
video: "https://youtu.be/XdtgzHzi5LY"
cover_stats:
  - ["36", "requirements"]
  - ["17", "test vectors"]
  - ["44", "worked cases"]
  - ["11", "open questions on MECD"]
imprint:
  Prepared by: "CarbonMarketsHQ"
  Repository: "https://github.com/CarbonMarketsHQ/ecooking-algorithm-validation"
  Walkthrough video: "https://youtu.be/XdtgzHzi5LY"
  The study: "[The end-to-end digital value chain of an eCooking carbon credit](https://mecs.org.uk/wp-content/uploads/2026/12/Final-Report-v1.3-designed.pdf), final report, December 2026, and its [web guide](https://www.carbonmarketshq.com/ecooking-dmrv)"
  Licence: "Text, checklist, procedure and test vectors under Creative Commons Attribution 4.0. Code under MIT."
  Use of AI: "Generative AI was used to analyse the methodology text and the GS11817 records, to draft vector cases and their hand calculations, to write the build, check and runner scripts and to revise text. Every expected output was checked line by line, and a check script re-evaluates all hand arithmetic. The author reviewed all content and takes responsibility for it."
  Suggested citation: "Prajapati, G. (2026). Validating metered electric-cooking calculations: a method for VVBs, with test vectors for MECD v2.0 and v2.1. Package release 1.0.0. CarbonMarketsHQ. https://github.com/CarbonMarketsHQ/ecooking-algorithm-validation"
---

# Summary

Software turns the meter readings of electric cookstoves into energy, and the energy into emission reductions. Gold Standard's methodology for metered cooking devices (MECD) asks the verifier to validate that software (Gold Standard, 2026a, §§14.4.2.3 and 14.1.3(e)), but neither version 2.0 nor version 2.1 says what to look at, how to test it or what counts as a pass. The MECS study "The end-to-end digital value chain of an eCooking carbon credit" recommends that crediting programmes set out that test in a methodology annex, with published test cases and their expected results, a re-run of the calculation on real project data, a pass mark and rules for re-testing (Prajapati et al., 2026, recommendation R1). This package is a draft of that annex for MECD v2.0 and v2.1. It is a proposal: no programme has adopted it, and its pass marks and sample sizes are offered for consultation.

::: keyfigs 36|requirements in a graded checklist, from the meter to the registry;17 and 44|test vectors and worked cases, every answer worked by hand;11|points where MECD v2.1 can still be read more than one way;1,667|GS11817 credits reproduced three ways from the public record

The package has five parts:

- a checklist of 36 requirements: three are required by MECD, three apply under a programme condition and 30 are the study's proposals (Section 3);
- 17 test vectors with 44 cases, which test the two layers of the calculation separately (Section 4);
- a runner, a command-line program that sends each case to the software under test and writes a conformance report (Section 4.3);
- a five-step procedure for the verifier with proposed values: every applicable case must pass, and 60 devices chosen by the verifier are recalculated from their raw readings and must match within 0.001 tCO2e each (Section 2);
- a demonstration on public records (Section 5).

Working each case by hand meant choosing one interpretation of every clause it touches. At 12 points MECD v2.0 can be read in more than one way, with different credited quantities. Version 2.1 settles one, and Table 5 lists all 12 as drafting questions. Until a programme settles each point, the developer declares its interpretation, under a rule that stops it from simply choosing the one that credits most (Section 4.2).

Two demonstrations show what the package finds. Recomputed three ways from public records, GS11817, the first fully digital cookstove issuance under Gold Standard, gives the published 1,667 credits each time, with Gold Standard's own calculation tool as the independent reference. Run against CarbonMarketsHQ's open-source MECD v2.0 implementation, the vectors found five defects. Most cases on raw readings could not run at all, because that step happens in the developer's own data pipeline, which is therefore what a verifier has to test.

::: mdtable u:1.4,4.6 | Where to start
| If you are | Start with |
| --- | --- |
| A project developer or dMRV provider | The [walkthrough video](https://youtu.be/XdtgzHzi5LY) and the demo run in the [repository](https://github.com/CarbonMarketsHQ/ecooking-algorithm-validation), then the [runner guide](https://github.com/CarbonMarketsHQ/ecooking-algorithm-validation/blob/main/runner/README.md): declare your choices, connect your system and run the vectors. |
| A verifier (VVB) | Section 2 for the procedure, then Section 3 and the full checklist in [checklist.yaml](https://github.com/CarbonMarketsHQ/ecooking-algorithm-validation/blob/main/checklist/checklist.yaml). |
| A crediting programme | Table 5, the drafting questions, and the proposed values in Table 2. |
| New to the topic | The study's web guide, [Building trust in meters and software](https://www.carbonmarketshq.com/ecooking-dmrv/verifying-software). |

# 1. The gap and the two layers

MECD §14.4.2.3 requires the algorithms that convert raw meter telemetry into energy to be "fully documented, transparent, and subject to VVB validation", and §14.1.3(e) asks the verifier to "validate the data aggregation scripts/algorithms" and spot-check the consolidated database. Gold Standard's pilot requirements for VVBs add independent calculations (Gold Standard, 2025a, §§3.2.1 and 3.2.5). None of these clauses names the evidence a verifier should receive, the procedure to follow or the criterion for a pass, and MECD v2.1 leaves them unchanged (Gold Standard, 2026e).

The closest existing tests, in Annex A.3 of Gold Standard's D-SMART tool and in the Article 6.4 cooking methodology, were written for stove-use monitors that detect cooking events. They measure how well events are classified, which is a different question from whether the arithmetic from meter readings to credits is right. The final report reviews these precedents ([Sections 4.2.2 and 4.3.5](https://mecs.org.uk/wp-content/uploads/2026/12/Final-Report-v1.3-designed.pdf)).

The calculation divides into two layers that need different references. Layer 1 turns raw readings into each device's energy for the period. Its only reference is the clause text: the gap rule for missing data (§14.4.3.1), dormant devices (§14.1.4) and automated outlier checks (§14.4.2.1). Several of its rules are left to the developer, such as the physical limit used to reject a reading and how the 25th percentile used to fill gaps is computed, so the vectors for them give an expected output for each declared choice. Layer 2 turns device energy into emission reductions, and its reference is the methodology's equations, with Gold Standard's calculation tool where one exists for the version applied.

The checklist covers the whole chain from the device to issuance. The vectors cover only the calculation. Measurement accuracy, data security and the link to the registry are assessed through the checklist's evidence items. Where this document says MECD does not specify a rule, it means the clauses cited, in both v2.0 and v2.1. Clause references are to v2.0, whose numbers v2.1 keeps.

CarbonMarketsHQ, which maintains the package, led the methodology digitisation behind the GS11817 issuance, wrote the MECD v2.0 implementation tested in Section 5 and develops open-source dMRV software that will be tested against the package. For that reason no expected output comes from any implementation, the runs on CarbonMarketsHQ's software are called demonstrations rather than validations, and changes to expected outputs and pass marks are not decided by CarbonMarketsHQ alone (Section 6).

# 2. How a verifier uses the package

A verification follows the five steps the final report proposes (Prajapati et al., 2026, Section 4.2.2), with the checklist worked through alongside them. Table 1 sets out what happens at each step.

::: mdtable 1.15,3.6,1.75 | The verifier's five steps | The developer's evidence handover has ten items, from the device register and raw monitoring dataset to the transformation record, calculation package, logs, calibration evidence, audit trail and reproduction instructions. The verifier's handover to the programme has six, among them the algorithm validation result (item 2.3). They are the study's digital evidence package (final report, Section 4.2.5, Table 11), listed with their clause anchors in checklist/evidence-package.yaml. The full procedure is in procedure/procedure.yaml.
| Step | What happens | What the verifier keeps |
| --- | --- | --- |
| 1. Freeze | The verifier records the exact version of every component that can change the credited quantity, from the reading at the device to the calculation, such as a release number or code commit, with a checksum (hash) of the code and parameter tables where the code is available. It also records the parameter set, the level the developer claims (see below), the declarations file (Section 4.3) and the deployment control statement, which lists the controls the developer must keep operating, such as calibration and the action on a flagged reading. | The developer's evidence handover |
| 2. Run the vectors | The developer runs the vectors on the frozen system and hands over the conformance report. The verifier runs or witnesses a second session and adds fresh instances: new inputs within each vector's stated ranges, with answers it works out itself. | Both conformance reports, the fresh inputs and the verifier's working |
| 3. Replay | The verifier draws its own sample of devices and recalculates their results from the raw readings, by hand, in a spreadsheet or with its own tool. | How the sample was drawn, its random seed and the comparison |
| 4. Decide | The verifier applies the pass mark and grades each stage of the chain. | The algorithm validation result, for the programme (item 2.3) |
| 5. Re-test | The verifier checks the change log for changes during the period and the re-tests that followed them. | The change log and any change plan |

Fresh instances and the replay answer a fair objection. Agreement between a system and its test cases covers only the cases tested. Publishing fixed vectors takes the choice of cases away from the developer, but a system can be written to recognise published cases. Fresh instances, and records the verifier chooses itself, cannot be anticipated. A generator that draws fresh instances and works out their answers automatically is planned for release 1.1.

The final report left the pass mark, the sample, the treatment of failures and the re-test triggers to programmes. Table 2 proposes values for each. They are for consultation, and the threshold and sample size should be calibrated on metered data.

::: mdtable 1.1,5.0 | Proposed values for what the final report leaves to programmes | The reasoning for each value is in procedure/procedure.yaml.
| Value | Proposal |
| --- | --- |
| Pass mark | Every applicable case matches its expected output within the vector's tolerance, and no failed case is accepted. In the replay, each sampled device's emission reductions match the reported value within 0.001 tCO2e, and the sampled total within 0.01%. |
| Sample | 60 devices drawn at random by the verifier, plus up to 10 from each exception category: gap-filled, excluded, with flagged readings, with readings before registration, and the top 1% by energy. |
| Failed cases | A failed case means the algorithm is not validated: the developer corrects the system, freezes it again and re-runs every vector. A sampled device reported above its recalculated value is credited at the recalculated value. Until the cause is found, the largest percentage over-statement in the sample is deducted from the whole period, and if the cause is a rule of the system rather than one record, the replay extends to every device the rule affects. |
| Re-test triggers | Any change to the calculation code, to firmware that alters what a reading means, to the parameter set or to the data structure. A new device model, a new methodology version or programme clarification, or a move to a new platform. And in any case at every verification. |

The grade uses the four levels the study defines for metered electric cooking: digital data collection (Level 0), digital quantification (Level 1), digital assurance (Level 2) and digital end-to-end (Level 3) (Prajapati et al., 2026, Section 2.2). Each of six stages is rated separately: measurement at the device, transmission and storage, calculation, reporting, verification and issuance. The overall level is that of the lowest stage. The study rates GS11817 at Level 2 on every stage from measurement to verification, with the chain breaking at issuance, where documents were submitted and serial blocks issued (Prajapati et al., 2026, Table 15). The descriptors for each stage and level are in checklist/levels.yaml.

Gold Standard's draft requirements for digital MRV solutions, put to consultation in October 2026, would make reproducibility the main test of a dMRV system whether or not its source code is disclosed (Gold Standard, 2026f, §§3.4.3 and 4.7.3). The vectors and the replay test reproducibility through inputs and outputs, so closed-source software is tested the same way as open-source software. The draft would also let a change plan name the protocol by which anticipated changes are tested (§§5.2.1 and 5.2.2), and a full run of a named release of these vectors is a protocol of that kind. It would also let Gold Standard recognise a reusable dMRV software core at a stated version (§§6.4 and 6.5), and a conformance report could support such a recognition, though not replace it. The draft is not adopted.

# 3. The graded checklist

The checklist has the 36 requirements of the final report (Table 17), from the meter to the registry. Each row gives the evidence to ask for, a test and a proposed acceptance criterion. By stage, the rows cover measurement at the device (3), transmission and storage (10), calculation (5), reporting (3), verification (1), issuance (2), operations (3), data governance (7), and transfer and Article 6 reporting (2). Each carries one of three status words, and a verifier reports the two kinds of finding separately:

- **Required:** the row rests on a MECD clause, and failing it is a nonconformity under the programme's rules;
- **Conditional:** the row applies only under a programme, route or condition, and failing it is a nonconformity where the condition applies;
- **Proposed:** the row is the study's proposal, and failing it is reported as a gap until a programme adopts the requirement.

::: table checklist-binding

Validating the calculation itself is not a row, because §§14.4.2.3 and 14.1.3(e) make it the verifier's own duty: the procedure in Section 2 is how the package proposes it be done. Several proposals build on a clause without being required by it. MECD requires automated checks for outliers, errors and tampering (§14.4.2.1) but sets no limit, so the checklist's device limit (row 14) is a proposal. Row numbers here are those of the full checklist. Most of the proposals come from what went wrong, or was put right, in the GS11817 verification. The package adds four project documents to the study's evidence package: the declarations file, the deployment control statement, the change log and change plan, and the household consent records.

Applied to GS11817 from public records only, five proposed rows show gaps. The readings do not say that the energy is computed by the device's firmware from time and power settings rather than measured by a meter (row 1). The bench test of accuracy was not repeated in households (row 3). Emission reductions exist only as a fleet total, not per device (row 16). Evidence reached the verifier as shared files (row 21). And registry serial blocks do not link back to the calculation (row 24). Several rows cannot be assessed from public documents, because the information sits in the developer's systems. GS11817 applied MECD v1.1, so the Required rows, which rest on v2.0 clauses, are not findings against it. The row-by-row assessment is in checklist/checklist.yaml.

# 4. Test vectors

## 4.1 What a vector holds

Each vector tests one rule of the methodology. It quotes the clauses it tests, cites the source it came from, lists the methodology versions it applies to and the choices its expected outputs depend on, and holds one or more cases. Each case gives the input, the declared choices, the expected output and the hand calculation behind it, one step per line, so that a reviewer can check it with a calculator. Where a known wrong implementation gives a different output, the case records that too, so that a failure can be diagnosed as well as detected. Each case has one of three statuses: fixed (the methodology text fixes the answer), declared (the answer depends on a choice the developer declares) or proposal (the case tests a study proposal). A check script re-evaluates all 153 lines of hand arithmetic. It checks arithmetic only: interpretation is for review by Gold Standard, verifiers and the study team.

::: box A worked case: L1-07, a device that starts part way through a period | A 100-day monitoring period starts on 1 January 2026, and device D-0701 is registered on 2 March, day 61. From registration it records 1.0 kWh a day for 12 days and 2.0 kWh a day for 12 days, then nothing for 16 days. If possible data counts from registration (case L1-07a), 16 of 40 days are missing, a gap share of 0.4, below the 50% limit of §14.4.3.1. The 16 days are filled at the device's own 25th percentile, 1.0 kWh, and the device is credited 36 + 16 = 52 kWh. If possible data counts from the start of the period (case L1-07b), 76 of 100 days are missing, a share of 0.76, and the device is excluded. MECD does not say which applies (question Q06 in Table 5), so the developer declares it and the runner checks the matching case.

::: table vectors-short

The failures recorded in GS11817 cluster in layer 1, where the verifier raised most of its findings: readings above the stove's physical maximum, days without data, repeated rows, and use before a stove reached its household (Earthood, 2026, CL#03). In layer 2 they concern parameters rather than equations: fuel shares swapped between natural gas and LPG, an outdated grid-loss value left in the data after an update, and a leakage placeholder carried from an option the project had not selected (Earthood, 2026, CL#01 and CAR#01). None of these errors would have been found by checking the equations alone, so L2-01, L2-02 and L2-04 test that the calculation takes the parameter it should, and checklist row 17 covers where each parameter value comes from. Three cases were added for MECD v2.1: baseline emissions are zero when there is no metered use (L2-05e), and the downward adjustment factor is applied to each vintage (L2-10a, with its v2.0 counterpart L2-10b). Every case, with its input data and hand calculation, is in the [vectors folder](https://github.com/CarbonMarketsHQ/ecooking-algorithm-validation/tree/main/vectors).

## 4.2 Where MECD can be read more than one way

Where the text supports more than one interpretation, the vector was computed each way. Table 5 lists the 12 points where the results differ. Each is offered to Gold Standard as a drafting question that a sentence of clarification would settle.

::: mdtable 0.4,0.55,3.6,2.1 | Drafting questions: where interpretations of MECD v2.0 give different results | Full wording of each question in the vector files. Method 2 back-calculates baseline energy from metered electricity and is the method electric pressure cookers and induction stoves usually use.
| # | Vector | The point | Difference in the vector |
| --- | --- | --- | --- |
| Q01 | L1-01 | Whether a reading above the device's physical limit is missing data or zero use | The day refilled at the 25th percentile, or counted as zero |
| Q02 | L1-02 | How a system shows a day of no use apart from a day of no data | 8.35, 7.0 or 11.1 kWh for one device, by how days are classified |
| Q03 | L1-04 | Whether a device's energy counts from commissioning, from sale or from registration to the end user | A different first day of credited use |
| Q04 | L1-05 | Whether the 50% gap limit is counted in days, hours or readings | The device either side of the limit |
| Q05 | L1-06 | Which definition of the 25th percentile fills gaps | 11.2, 11.5 or 11.7 kWh credited |
| Q06 | L1-07 | When a device's possible data begins if it starts part way through a period | 52 kWh credited, or the device excluded |
| Q07 | L2-03 | Whether the meter-error uplift reaches the Method 2 baseline as well as activity emissions | Baseline of 28.8 or 29.952 tCO2e |
| Q08 | L2-04 | Whether the 2% market leakage is taken before or after embodied emissions | 0.3864 or 0.38504 tCO2e |
| Q09 | L2-05 | Whether the per-capita cap applies to Methods 1 and 2. Settled in v2.1: it does | 230.4 or 259.2 tCO2e baseline |
| Q10 | L2-05 | Whether the cap applies to the fleet, counted by operational devices, or to each household's combined use | 4.0, 5.12 or 7.2 tCO2e under three interpretations |
| Q11 | L2-06 | Whether embodied emissions are deducted on the cumulative cohort or the year's new devices | 5.1 or 1.7 tCO2e in year two |
| Q12 | L2-07 | How annual quantities apply to a period shorter than a year | Baseline 69% higher without scaling |

Q06 and Q12 arise in every growing programme and every Interim Issuance Track period, the short periods of early issuance. A further hazard arises between versions: MECD v1.1 numbers its leakage options the other way round from v2.0, so a system migrated from one to the other that stores the option by number applies the wrong one (vector L2-04). MECD v2.1 adds one more: its per-capita cap counts the devices distributed during the monitoring period, which read literally would leave out stoves distributed in earlier periods.

The vectors do not resolve these points: each asks the developer to declare an interpretation, and the verifier checks that the system follows it. A declaration alone would let a developer choose the interpretation that credits most. The package therefore proposes that the verifier accepts a declared interpretation only if the programme has accepted it in writing, or if the monitoring plan discloses it and it is the more conservative one. Once a programme settles a point, the declaration drops out of the vector.

## 4.3 Running the vectors

The runner sends each case to the system under test and checks the answers without access to its code. The developer connects the two with an adapter, a script that passes one case to the system as JSON and returns its outputs. The adapter should only translate formats and call the frozen system's own calculation, and the verifier inspects it, or watches it run, to confirm that it calculates nothing itself. In practice most of an adapter's work is converting each case into the system's own input format, and the system's outputs and messages into the vectors' names and wording.

The developer's declarations file names the methodology version and the value of every choice the vectors ask for. The runner then runs every fixed and proposal case for that version, and the declared cases that match the developer's choices or a rule the version settles. Each case gets one verdict: passed, failed (naming the mistake where the output matches a known wrong one), missing (an expected output was not returned), error (the adapter failed to run), not applicable (it tests a choice the developer did not make) or undeclared (it needs a declaration the developer did not make). An undeclared case is a finding, because the system's behaviour on that point is unspecified. Where a system splits the two layers between components, each component is run against its own layer, and the verifier checks that the energy leaving the first is the energy the second receives.

In self-test mode the developer sees every expected value. In witnessed mode, for a session the verifier runs or observes, expected values are shown only for failing cases, which matters most for fresh instances. Either way the runner writes a conformance report that records the package release, the system and its version, the methodology version, a hash of the declarations file and the result of every case. The report can serve as the algorithm validation result in the verifier's handover to the programme. The [runner guide](https://github.com/CarbonMarketsHQ/ecooking-algorithm-validation/blob/main/runner/README.md) sets out the adapter contract and the report format.

# 5. Demonstration

## 5.1 GS11817 recomputed from the public record

The second monitoring period of GS11817, 1 December 2023 to 27 August 2024, has public records. The device list in the GS11817 Hedera record, kept on the public ledger where the digital methodology recorded each device's energy, gives 3,254 devices with 675,044.94 kWh between them, 710 of them at zero. The replay step was tried on that record by computing the period's emission reductions three ways: by hand from the MECD v1.1 equations for Method 2 (Gold Standard, 2022), in Gold Standard's own calculation tool, in the copy published for GS11817, with no formula changed (ATEC, 2025), and with the digital methodology that produced the published figure (CarbonMarketsHQ, 2026a).

::: table gs11817

All three give 1,667.833 tCO2e and 1,667 credits. CarbonMarketsHQ built the third route, so on its own that agreement would prove little. What makes the result useful is the second route: the reference that confirms it is Gold Standard's tool, which CarbonMarketsHQ did not write. The replay has limits. It starts from device totals, so it checks layer 2 but not layer 1, whose readings are not public, and it cannot split the result between the 2023 and 2024 vintages. The monitoring report and the digital record also round some parameters differently, such as grid losses of 10.0613% against 10.06%. The credits do not change, but a verifier would find two values for each parameter, which the freeze step and checklist row 17 avoid by asking for one versioned parameter set.

## 5.2 The open-source MECD v2.0 implementation against the vectors

The vectors were run against CarbonMarketsHQ's open-source MECD v2.0 implementation for Hedera Guardian, an open-source platform for digital methodologies, as published on 7 May 2026 (CarbonMarketsHQ, 2026b). No issued credit is affected: GS11817 ran on a different implementation, and no credits are known to have been issued with this one. The run used the 41 cases of the October 2026 draft, written before the three v2.1 cases. Seven passed, nine failed and 25 could not be run. The nine failures have five causes, and in each the methodology text supports the vector's expected value:

- the downward-adjusted baseline is reported in place of business-as-usual emissions, so the difference that §7.7.1 asks the monitoring report to show reads as zero;
- embodied emissions are deducted in full when devices are disseminated, where §9.2.2.3(b) spreads them over five years;
- gaps are filled from the 25th percentile of the whole fleet's totals rather than from the device's own data, as §14.4.3.1(a) requires;
- a repeated device-day record is counted twice, with no check of the kind §14.4.2.1 requires;
- baseline fuel shares that do not sum to one are rescaled silently, which hides a data-entry error.

Of the 25 cases that could not run, 14 are layer 1 cases. The implementation receives each device's energy for the period, so the step from raw readings to device energy, where gaps are counted and outliers removed, happens earlier, in the developer's own pipeline. A verifier cannot audit that step from the digital methodology. It has to test the developer's pipeline, as the GS11817 verifier did when it reviewed the developer's aggregation code and raw data. The other 11 are layer 2 cases where the implementation has no input for a choice MECD leaves open, or no output the package asks for, such as per-device results. The harness, the field mapping and the full results are in the [demonstration folder](https://github.com/CarbonMarketsHQ/ecooking-algorithm-validation/tree/main/demonstration).

# 6. Limits, next steps and custody

The package was built and tested on public records and synthetic cases. No verifier has yet applied it to a live verification with a developer's raw data, which is the trial recommendation R1 asks for, and its threshold and sample size have not been calibrated on fleet data. It does not yet cover test cases that span several monitoring periods, accuracy testing of meters built into a stove's control board or of computed energy, security testing, recognition across programmes, or the link from registry serial blocks to their issuance record. Other methodologies are not covered either: Gold Standard's RECH with D-SMART, Verra's VM0050, the Global Carbon Council's GCCM013 and the Article 6.4 cooking methodology A6.4-AMM-004.

Three groups can act on it now. Gold Standard can answer the drafting questions of Table 5, which would let every project use the same interpretation. Verifiers can try the procedure on a live MECD verification. dMRV providers can run the vectors on their systems and publish their conformance reports.

The source files are kept in a [public repository](https://github.com/CarbonMarketsHQ/ecooking-algorithm-validation) with numbered releases, and this document and the runner are built from a release. A vector is never changed in place: a correction produces a new version and a new release, recorded in the changelog. CarbonMarketsHQ maintains the package, but changes to expected outputs and pass marks are decided by a review group that includes a crediting programme or verifier, and developers, and a new or corrected expected output needs two independent hand calculations, one of them from outside CarbonMarketsHQ. The repository can move to a neutral custodian when one is agreed.

# References

::: references
