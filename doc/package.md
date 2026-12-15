---
title: "Validating metered electric-cooking calculations"
subtitle: "A method for VVBs, with test vectors for MECD v2.0 and v2.1"
audience: "For project developers, dMRV providers, verifiers (VVBs) and crediting programmes"
status: "Version 1.0, December 2026"
repository: "https://github.com/CarbonMarketsHQ/ecooking-algorithm-validation"
video: "https://youtu.be/XdtgzHzi5LY"
---

# Executive summary

Gold Standard's methodology for metered cooking devices (MECD v2.0) requires the verifier to validate the software that turns raw meter readings into energy, and the scripts that aggregate those data into emission reductions (Gold Standard, 2026a, §§14.4.2.3 and 14.1.3(e)). It does not say what the verifier should look at, how to test it or what counts as a pass. Version 2.1, in force from 2 January 2027, leaves both clauses unchanged (Gold Standard, 2026e). The study "The end-to-end digital value chain of an eCooking carbon credit" recommends that crediting programmes set out that test in a methodology annex, with published test cases and their expected results, a re-run of the calculation on real project data, a pass mark and rules for re-testing (Prajapati et al., 2026, recommendation R1). This package is a draft of that annex for MECD v2.0 and v2.1, tested on public records.

It has five parts.

- A checklist of 36 requirements, from the meter to the registry, each with the evidence to ask for, a test and a proposed pass mark. Three are required by MECD, so failing one is a nonconformity. Three apply only in some cases, such as credits authorised for Article 6, and failing one is a nonconformity where it applies. The other 30 are the study's proposals, and a failure is reported as a gap until a programme adopts the requirement.
- Seventeen test vectors, each a set of worked test cases for one rule, with 44 cases between them. They test the two layers of the calculation separately. Seven cover layer 1, raw meter readings to device energy, where the only reference is the clause text. Ten cover layer 2, device energy to emission reductions, where the reference is the methodology's equations. Eight of the vectors reproduce errors recorded in the public verification of GS11817, the first fully digital cookstove issuance under Gold Standard. Every expected output was worked out by hand, never taken from software.
- A command-line program, the runner, that sends each case to the software under test through a short connecting script (an adapter) and writes a test report (the conformance report).
- A five-step procedure for the verifier, with proposed values for the pass mark, the sample size, the treatment of failed cases and the triggers for re-testing.
- A demonstration that recomputes the GS11817 result from its public record and runs the vectors against an open-source MECD v2.0 implementation.

Working each case by hand meant choosing one interpretation of every clause it touches. At 12 points in MECD v2.0, two interpretations give different credited quantities. Version 2.1 settles one of them by applying the per-capita cap to Methods 1 and 2 as well as Method 3 (§7.4.3.1). The other 11 remain. One is the gap rule for missing data. A device registered part way through a period has no data from before its registration. If that time counts as missing, the device can be excluded for too much missing data. If missing data is counted only from registration, the device keeps its energy. Another is how yearly quantities apply to shorter periods: in one vector, applying an annual cap in full to a 73-day period makes the baseline 69% higher than scaling the cap to the 73 days. The vectors handle each point by asking the developer to declare an interpretation. A short clarification from Gold Standard would let every project use the same one.

Gold Standard's draft requirements for digital MRV (dMRV) solutions, put to public consultation in October 2026, would make reproducibility by a third party the main test of a dMRV system. They would also let a developer's change plan, its plan for anticipated software changes, name its own test protocol (Gold Standard, 2026f, §§3.4.2, 4.7.3 and 5.2). The draft does not say how reproducibility is shown for metered electric cooking. The package's vectors and its replay step, which re-runs the calculation on real project data, are one way to show it, and running a named release of the vectors in full could serve as a change plan's test protocol. The draft is not adopted, and the package cites it as a consultation version only.

The replay step was tested on the second monitoring period of GS11817, as far as public records allow. The raw readings are not public, so the test starts from the device totals recorded on the Hedera public ledger and covers layer 2 only. Three routes reach the same result: a hand calculation from the MECD v1.1 equations, the version GS11817 applied, Gold Standard's own published calculation tool, and the digital methodology, the software encoding the methodology's equations, that produced the published figure. All three give 1,667.833 tCO2e and 1,667 credits. The reference that confirms the result is Gold Standard's tool, not software built by CarbonMarketsHQ, which maintains this package and led the methodology digitisation behind GS11817.

CarbonMarketsHQ also wrote an open-source MECD v2.0 implementation. The package's October 2026 draft had 41 cases, before three were added for MECD v2.1. Run against that implementation, seven passed, nine failed and 25 could not be accepted as input. The failures trace to five defects. No issued credit is known to be affected: GS11817 ran on a different implementation, and no credits are known to have been issued with the v2.0 one. The 25 cases could not be run because that implementation receives only each device's total energy for the period. Layer 1, from raw readings to energy, happens earlier in the developer's own data pipeline, and that is where most of the GS11817 findings arose. A verifier validating a metered electric-cooking system has to test that pipeline, not only the digital methodology.

# 1. Introduction

## 1.1 The gap

Two MECD clauses require the verifier to validate the calculation without saying how. Section 14.4.2.3 states that "the data processing algorithms or software scripts used to convert raw meter telemetry (e.g., electrical current, time-series pulses, fuel mass) into final energy consumption metrics (TJ/kWh) shall be fully documented, transparent, and subject to VVB validation." Section 14.1.3(e) adds that "the VVB shall validate the data aggregation scripts/algorithms and audit the consolidated project database summaries (via spot-checking)", without auditing the whole raw dataset. Gold Standard's pilot requirements for VVBs ask for independent calculations and for verification of the calculation and algorithm (Gold Standard, 2025a, §§3.2.1 and 3.2.5). None of these clauses names the artefacts a verifier should receive, the procedure to follow or the criterion for a pass, and MECD v2.1 leaves them unchanged.

The study found that the closest existing tests were written for a different technology (Prajapati et al., 2026, Section 4.2.2). Annex A.3 of Gold Standard's D-SMART tool (Digital Stove Monitoring, Analysis and Reporting) tests how stove-use monitors classify cooking events, and Article 6.4's cooking methodology asks for disclosure of stove-use algorithms and paired raw and processed data. Both address cooking events inferred by monitors, not software that converts meter readings into credits. D-SMART's 5% error rate and 50-file sample measure how well events are classified against annotated files, which is a different question from whether the arithmetic is right. The study proposed a five-step procedure and a digital evidence package, and listed the values programmes would still have to set. It made the test the first of its 33 recommendations (R1), led by crediting programmes and supported by VVBs and developers of digital methodologies. This package is the annex R1 describes, for MECD. Section 2.4 shows where it meets Gold Standard's consultation draft on requirements for digital MRV solutions.

## 1.2 What the package contains

The five parts listed in the executive summary are set out in Sections 3 to 6. The checklist, the evidence items, the dMRV levels and the five-step procedure are taken from the study's final report (Prajapati et al., 2026, Table 17, Section 4.2.5, Section 2.2 and Section 4.2.2). The test vectors, the runner and the proposed values for what the report left open are new in this package.

The checklist covers the whole chain from the device to issuance. The vectors cover only the calculation. Measurement accuracy at the device, data security and the link to the registry are assessed through the checklist's evidence items rather than through vectors.

The checklist rows, evidence items, vectors and procedure parameters are kept in machine-readable source files, and this document and the companion website are both generated from them, so rows, numbers and clause references are the same in both.

## 1.3 Sources, interests and conventions

The package rests on public sources, with one exception. The public sources are:

- MECD v2.0, v2.1 and v1.1;
- Gold Standard's dMRV pilot documents and its consultation draft on requirements for digital MRV solutions;
- the GS11817 monitoring and verification reports on the Gold Standard assurance platform, and the GS11817 record on the Hedera public ledger;
- the ICVCM report on digital MRV and the Article 6.4 Supervisory Body's note on sampling;
- the study's final report.

The exception is one interview with a verification body, cited by role because attribution has not been agreed.

CarbonMarketsHQ, which maintains this package, led the methodology digitisation behind the GS11817 issuance, published the open-source MECD v2.0 implementation used in the demonstration, and is developing open-source dMRV software for metered electric cooking that will be tested against this package. For that reason no expected output in the package comes from any implementation. The runs against CarbonMarketsHQ's implementations in Section 6 are labelled demonstrations, not validations. Changes to expected outputs and pass marks are not decided by CarbonMarketsHQ alone (Section 8).

Where the package says that MECD does not specify something, it means that the clauses cited, in v2.0 and v2.1, do not. Where it speaks of interpreting a clause, it means a way of reading the text, never a meter reading. The creditable data chain, a term taken from Gold Standard's consultation draft, means every component that can change the credited quantity, from the reading at the device to the calculation, with the parameter tables it reads. Clause references are to MECD v2.0 unless another version is named. Version 2.1 keeps the clause and equation numbers. Requirements without a methodology clause are labelled as proposals wherever they appear.

# 2. How a VVB uses the package

## 2.1 Two layers, two references

The calculation divides into two layers that need different references for their expected outputs.

Layer 1 turns raw telemetry into each device's energy for the period. Section 14.4.2.3 covers it, together with the conversion of readings to energy, and the only reference is the clause text: the gap rule (§14.4.3.1), the treatment of dormant devices (§14.1.4) and the requirement for automated outlier checks (§14.4.2.1). Several of its rules are left to the developer, among them the physical limit used to reject a reading, whether to fill gaps at all, and how to compute the 25th percentile used to fill gaps. Vectors for these rules take the developer's declaration as an input and give the expected output for each declaration, rather than asserting a single correct answer.

Layer 2 turns device energy into emission reductions. Section 14.1.3(e) and the pilot requirement for independent calculation cover it, and the reference is the methodology's equations, together with Gold Standard's emission-reduction calculation tool where one exists for the version applied.

## 2.2 The order of work

A verification using the package follows the five steps of Section 5, with the checklist worked through alongside them:

- Step 1, freeze: the VVB records the exact version of each component of the creditable data chain, such as a release number, a code commit or a container digest, with a fingerprint (hash) of the calculation code and parameter tables where the code is available. It also records the parameter set, the conformity level claimed, the developer's declarations file and the deployment control statement, which sets out the controls the developer must operate for the tested system to keep working as tested, such as calibration, credentials and the action on a flagged reading. These come in the developer's evidence handover to the VVB (Annex A, items 1.1 to 1.10).
- Step 2, test cases: the developer runs the vectors on the frozen system as a self-test and supplies the conformance report. The VVB runs or witnesses a second session, and draws fresh instances of the vectors that the developer has not seen.
- Step 3, replay: the VVB draws its own sample of devices and recalculates their results independently, starting from the raw readings, by hand, in a spreadsheet or with its own tool, then compares them with the reported values.
- Step 4, decide: the VVB applies the acceptance threshold and grades each stage. It reports the result to the programme in its verification report, the second evidence handover (Annex A, items 2.1 to 2.6).
- Step 5, re-test: the VVB checks the change log for changes during the period and the re-tests that followed them.

The checklist rows are worked through across steps 1 to 4. Most need evidence items from the developer's handover, and the rows on calculation are tested through the vectors and the replay.

Section 5 sets out the procedure in full.

## 2.3 Grading

The grade uses the four levels the study defines for metered electric cooking: digital data collection (Level 0), digital quantification (Level 1), digital assurance (Level 2) and digital end-to-end (Level 3) (Prajapati et al., 2026, Section 2.2). Each stage of the chain is rated separately, and the overall level is that of the lowest-rated stage. Co-benefits are rated but do not set the overall level. Seven rows, on transfer, Article 6 reporting and data governance, are assessed and reported beside the grade but do not enter it.

The checklist separates findings that have the methodology's authority behind them from findings that rest on the study's proposals, and a VVB should report them separately. Each row carries one of three status words:

- **Required** (three rows): the row rests on a MECD clause. If the system does not meet the clause, the VVB raises a nonconformity under the programme's rules, whatever level the system reaches. The proposed acceptance criterion is a way of testing the clause, and until a programme adopts it the VVB judges the row against the clause itself.
- **Conditional** (three rows): the row applies only under a programme, route or condition, and its failure is a nonconformity where the condition applies.
- **Proposed** (30 rows): the row is the study's proposal. If it fails, the VVB reports a gap rather than a nonconformity, until a programme adopts the requirement. The validation of the calculation is not a row, because it is the VVB's own duty under §§14.4.2.3 and 14.1.3(e). Section 5 sets out how the package proposes it be done. The rows are requirements on the system and on the parties that run it. Table 1 gives the descriptor for each stage and level, with the checklist rows that support it. The mapping from rows to descriptors is this package's proposal.

::: table levels

GS11817 illustrates the scale. The study rates it at Level 2 on every stage from measurement to verification, with the chain breaking at issuance, where documents were submitted and serial blocks issued (Prajapati et al., 2026, Table 15).

## 2.4 The package and Gold Standard's consultation draft

Gold Standard's draft requirements for digital MRV solutions cover most of the ground of the checklist and say who assesses what, but leave the test of the calculation to the VVB. Table 2 maps the draft's clauses to the parts of the package that would answer them. Two points matter most. First, the draft makes reproducibility the operative test whether or not source code is disclosed (§§3.4.3 and 4.7.3). The vectors and the replay step test reproducibility through inputs and outputs, so closed-source software can be tested the same way as open-source software. Second, the draft lets a change plan name the protocol by which anticipated changes are tested, so that a change of an approved class needs no assessment before use (§§5.2.1 and 5.2.2). A full run of a named release of these vectors is a protocol of that kind.

::: table gs-consultation

The draft would also let Gold Standard recognise a solution core, the reusable part of a dMRV system, at a stated version, so that a VVB may rely on the recognition and assess only how a project deploys it (§§6.4 and 6.5). A conformance report against a named release of the vectors is evidence such a recognition could draw on. It does not replace recognition, and it does not replace the assessment of the deployment.

# 3. The graded checklist

Table 3 gives the 36 rows. The three shaded rows are Required by MECD and their failure is a nonconformity. Evidence items are numbered as in Annex A, which reproduces the study's evidence package with a column of clause anchors and four project documents added: the declarations file, the deployment control statement, the change log and change plan, and the household consent records. Acceptance criteria are proposals for consultation in every row.

::: table checklist

The three Required rows are the meter's maximum permissible error (row 2), the gap rule (row 5) and keeping household names and precise locations out of published data (row 33). The three Conditional rows are the energy used by the dMRV system (row 18), Article 6 reporting for authorised units (row 26) and data protection law (row 35). Several proposals build on a clause without being required by it. MECD requires automated checks for outliers, errors and tampering (§14.4.2.1) but sets no limit, so the device limit of row 14 is a proposal. Most of the proposals come from what went wrong, or was put right, in the GS11817 verification.

Annex B applies the checklist to GS11817 using only the public record. Because GS11817 applied MECD v1.1, the Required rows are shown for comparison rather than as findings. On the proposal rows the public record shows gaps: readings carry no label saying the energy is computed (row 1), the bench test was not repeated in the field (row 3), results exist only for the fleet (row 16), evidence reached the verifier as shared files (row 21), and the registry holds no link to the calculation (row 24). Several rows cannot be assessed from public documents at all, because the information sits in the developer's systems.

# 4. Test vectors

## 4.1 How a vector is built

Each vector tests one rule of the methodology. It names and quotes the clauses it tests, and cites the source it came from. It lists the methodology versions it applies to and the declarations its expected outputs depend on. It holds one or more cases. Each vector is a YAML file, a plain-text data format, and follows a published schema that defines its fields. Each case gives the input, the declared choices, the expected output and the hand calculation that produced it, one step per line, so that a reviewer can check it with a calculator. Where a known wrong implementation gives a different output, the case records that output too, so that a failure can be diagnosed rather than only detected.

Each case carries a status. A fixed case has an expected output that the methodology text fixes. A declared case has an expected output that follows from a value or interpretation the developer declares, because the methodology leaves it to the developer or can be interpreted more than one way. A proposal case tests a requirement the study proposes. A case that applies to only one version of the methodology says so. A declaration that a later version settles records the value it settles, so the developer need not declare it for that version.

Each vector also states which inputs may vary and what must remain true when they do. This lets a VVB draw fresh instances, as Section 5.3 describes.

The expected outputs were worked by hand from the methodology text. A check script re-evaluates every line of arithmetic in the hand calculations and confirms that each expected output matches the calculation that states it. The script checks arithmetic only. Errors of interpretation are for review by Gold Standard, VVBs and the study team. Outputs recorded for known wrong implementations are checked by hand, because the script does not cover them.

## 4.2 The vectors

Table 4 lists the 17 vectors. Eight reproduce errors recorded in the GS11817 verification, eight are derived from clauses with no observed failure behind them, and one tests a study proposal. Of the 44 cases, seven are fixed, 35 declared and two proposals.

::: table vectors

The documented failures cluster in layer 1, which is where the GS11817 verifier raised most of its findings: readings above the stove's physical maximum, days without data, repeated rows, and use before a stove reached its household (Earthood, 2026, CL#03). In layer 2 they concern parameters rather than equations: fuel shares swapped between natural gas and LPG, an outdated grid-loss value left in the data structure after an update, and a leakage placeholder carried from an option the project had not selected (Earthood, 2026, CL#01 and CAR#01). None of these errors would have been found by checking the equations alone. Vectors L2-01, L2-02 and L2-04 therefore test that the calculation takes the parameter it should, such as the selected leakage option rather than a placeholder, and checklist row 17 covers where each parameter value comes from.

Three cases were added for MECD v2.1. Under v2.1 the cap binds under Method 2 whenever back-calculated energy exceeds it, so the reading in which Eq. 13 ignores the cap (L2-05c) now applies only to v2.0. Case L2-05e tests the new rule that baseline emissions are zero when uncapped baseline energy is zero. Version 2.1 also applies the downward adjustment factor to each vintage, where v2.0 fixed one factor for the crediting period, so a monitoring period that spans two calendar years needs the factor of each year. Vector L2-10 tests this under v2.1 (L2-10a) and its v2.0 counterpart (L2-10b). The other changes in v2.1 that touch the calculation, such as new charcoal emission factors and a higher default efficiency for traditional charcoal stoves, change parameter values rather than rules, and the VVB checks them against the parameter set at the freeze step (checklist row 17).

## 4.3 What the vectors show about MECD

Writing an expected output requires choosing one interpretation of every clause the case touches. Where the text supports two interpretations, the vector was computed both ways. Table 5 lists the 12 points where the two computations differ, with the size of the difference. They are offered to Gold Standard as drafting questions: in each, the clause can be read two ways, and a sentence of clarification would settle which applies. Version 2.1 settles one.

::: table open-questions

The per-capita cap (Q09) was computed for every method in v2.0 but used only in the Method 3 equation, so for Method 2, which electric pressure cookers and induction stoves usually use, one interpretation capped the baseline when back-calculated energy exceeded the cap and the other left it uncapped. Version 2.1 applies it to Methods 1 and 2 through the ratio of capped to uncapped baseline energy. The meter-error adjustment (Q07) is meant to raise project electricity use when a meter's error is large. But the clause names the symbol EG_p,input,y, which Method 2 also uses for the baseline, and the suffix "_adj" also marks the downward uncertainty adjustment of Eq. 12, so the adjustment can be applied to the wrong quantity. Possible data for a device registered part way through a period (Q06) and annual quantities in a shorter period (Q12) arise in every growing programme and every Interim Issuance Track period. On Q10, v2.1 adds a further point: the number of operational devices in the cap now refers to the parameter for units disseminated during the period, which read literally would leave out devices disseminated in earlier periods.

A further hazard arises between versions. MECD v1.1 numbers its leakage options the other way round from v2.0: in v1.1 Option 1 multiplies emission reductions by 0.95, a 5% deduction, while in v2.0 Option 1 is de minimis and Option 2 a 2% deduction. A system migrated from one version to the other that stores the option by number will apply the wrong one. Vector L2-04 tests for it.

The vectors do not resolve these points. Each asks the developer to declare an interpretation, and the VVB checks that the system follows its declaration. A declaration alone would let a developer choose the interpretation that credits most. Until a programme sets one interpretation, the package therefore proposes that the VVB accepts a declared interpretation in only two cases: the monitoring plan discloses it and it is the more conservative one, or the programme has accepted it in writing. Once programmes set one interpretation for each point, the declaration drops out of the vector and projects no longer differ on it.

## 4.4 Running the vectors

The runner is a command-line program that sends each case to the system under test and checks the answers, without access to the system's code. The developer connects the two with an adapter, a short script that passes one case to the system as a JSON document and returns its outputs. The adapter should only translate formats and call the frozen system's own calculation. Before relying on the results, the VVB inspects the adapter, or watches it run against the frozen system, to confirm that it does no calculation of its own.

The developer's declarations file names the methodology version and the declared value of every choice the vectors ask for. For that version the runner selects every fixed and proposal case, together with the declared cases whose values match the developer's declarations or the interpretation the version settles.

The runner compares each output with the expected value, within the vector's tolerance for rounding, and gives each case one verdict:

- passed: every expected output is returned and matches;
- failed: an output has a different value, and where it matches a known wrong output the report names the mistake;
- missing: an expected output was not returned;
- error: the adapter failed to run;
- not applicable: the case tests a declared value or interpretation other than the developer's;
- undeclared: the case needs a declaration the developer did not make.

The VVB records an undeclared case as a finding, because the system's behaviour on that point has not been specified, and the matching rule cannot be validated until it is. A failed proposal case is reported as a gap, as a Proposed checklist row is. Some declarations are numbers rather than interpretations, such as a device's hourly limit. A case built on one number applies only to a system that declares that number, and the VVB covers other numbers with fresh instances.

Many systems split the two layers between components, for example a developer's data pipeline for layer 1 and a digital methodology for layer 2. Each component is then run against the layer it implements, with the cases of the other layer out of its scope. The VVB also checks that each device's energy leaving the first component is the energy the second one receives.

The runner has two modes. In self-test mode the developer sees every expected value. In witnessed mode, for a session the VVB runs or observes, expected values are shown only for failing cases. Either way it writes a conformance report that records the package release, the runner version, the system and its version, the methodology version, a fingerprint (hash) of the declarations file, the mode and the date. The report gives the result of every case and lists the declared options the run did not test, which are the interpretations the developer did not choose. That protects fresh instances, whose answers the developer has not seen, more than the published vectors, whose answers are public. The report can serve as the algorithm validation result in the VVB's handover to the programme (Annex A, item 2.3).

# 5. The determination procedure

## 5.1 Five steps

The procedure follows the five steps of the final report (Prajapati et al., 2026, Section 4.2.2). Table 6 sets out what the VVB records at each step, with the clauses of Gold Standard's consultation draft that each step would answer.

::: table procedure-steps

## 5.2 Proposed values for what the final report leaves open

The report left the acceptance threshold, the production sample, the treatment of failed cases and the re-approval triggers to programmes. Table 7 proposes each, with the reasoning. They are proposals for consultation. The threshold and the sample size should be calibrated on metered data, which Section 7 returns to.

::: table procedure-parameters

## 5.3 Fresh instances drawn by the verifier

A verification body interviewed for the study described its approach as checking that the digital system reproduces the emission-reduction calculation of the manual process. The study team's objection, discussed in that interview, is that agreement covers only the cases tested, and that the audited party chooses them. Publishing fixed vectors takes the choice of cases away from the developer, but agreement still covers only the inputs tested, and a system can be written to recognise published cases.

Two parts of the procedure answer it. At step 2 the VVB draws fresh instances of each vector: it chooses new values for the inputs the vector allows to vary, within the stated ranges, and works the expected outputs by hand or in a spreadsheet from the methodology equations. It keeps the inputs and its working with the verification records, so another assessor can repeat the check. The package proposes at least one fresh instance for each applicable vector. At step 3 the VVB recalculates production records it chose itself, which the developer cannot anticipate.

A generator that draws instances and works their expected outputs automatically is planned for release 1.1. It follows the pattern of the automated validation of cryptographic algorithms run by the US National Institute of Standards and Technology (NIST), in which the validating server generates fresh test sets for each session, keeps the answers, and shows expected values only for failing cases. Because the generator's code will be public, the protection will come from the random starting number (seed) the VVB chooses for each session. Its expected outputs will come from a reference calculation kept in the package and checked against every hand-worked case, never from a system under test.

# 6. Demonstration

## 6.1 GS11817 recomputed from the public record

GS11817's second monitoring period, 1 December 2023 to 27 August 2024, is the first fully digital cookstove issuance under Gold Standard, and its records are public. The device list on Hedera mainnet gives each of the 3,254 devices its energy for the period. The values sum to 675,044.94 kWh, and 710 of them are zero. Step 3 of the procedure, replay, was tried on that record by computing the period's emission reductions three ways:

- by hand, from the MECD v1.1 equations for Method 2 (Eqs. 2, 4, 5, 8 and 10), with the parameters in the monitoring report;
- in Gold Standard's own MECD v1.1 Method 2 calculation tool, as published for GS11817 on the assurance platform, recalculated with the period's parameters and the device total, with no formula changed;
- with the calculation block of the digital methodology that produced the published figure, rerun on the Hedera record.

::: table gs11817

The three agree to five decimal places. All give 1,667.833 tCO2e, rounded to three places, and 1,667 credits. CarbonMarketsHQ built the third of these systems, so on its own the agreement between the digital methodology and the published figure would prove little. What makes the result useful is the second route: the reference that confirms it is Gold Standard's calculation tool, which CarbonMarketsHQ did not write and which Gold Standard publishes for projects applying the methodology. This is the arrangement the procedure asks for, with expected outputs coming from a source independent of the system under test. The digital methodology checked here is the one that produced the published figure for GS11817, so the recomputation is also a check on the calculation behind issued credits, from the device totals onwards. It is a different implementation from the MECD v2.0 one in Section 6.2, and nothing found there applies to it.

The recomputation also shows the limits of a replay from public records. It starts from device totals, so it checks layer 2 but not layer 1, because the readings behind each total are not public. That step needs the developer's raw data and is where most of the GS11817 findings arose (Section 4.2). The split between the 2023 and 2024 vintages, 189 and 1,478 tCO2e, cannot be recomputed either, because the record holds one total per device for the whole period.

One difference in parameters appeared. The monitoring report's parameter tables give the baseline fuel amounts to five decimal places and grid losses of 10.0613%, while the digital record carries four places and 10.06%, the value in the report's comparison table. With the parameter-table values the result is 1,667.80 tCO2e rather than 1,667.83, and the credits are the same. A verifier comparing the two documents would still find two values for each parameter, which the freeze step and checklist row 17 avoid by asking for one versioned parameter set with the source of each value.

## 6.2 The open-source MECD v2.0 implementation against the vectors

::: include demonstration/mecd-v2.0-implementation/summary.md

::: table layer1-boundary

# 7. Limits and next steps

The package was built and tested on public records and synthetic cases. It has not yet been applied by a VVB to a live verification, and its proposed values have not been tested against a fleet's raw data. The package does not yet cover the following:

- applying the package with a VVB on a live project, using a developer's raw data, which is the trial R1 asks for;
- the instance generator, planned for release 1.1, with chained cases that span several monitoring periods, such as embodied emissions over a five-year cohort and the factor for each vintage;
- testing device accuracy for built-in meters, computed energy and other meter types, which links to the study's recommendations to the International Electrotechnical Commission (IEC) and test laboratories;
- setting the acceptance threshold and sample size from fleet data rather than by reasoning;
- other methodologies, including Gold Standard's RECH (Reduced Emissions from Cooking and Heating) with D-SMART, Verra's VM0050, the Global Carbon Council's EAP002 (now GCCM013) and the Article 6.4 cooking methodology A6.4-AMM-004;
- security testing of the data chain;
- recognition of a validation across programmes, and VVB competence;
- the registry-side link from each serial block to its issuance record (checklist rows 23 to 25).

The 11 drafting questions still open after v2.1 are for Gold Standard. A VVB that has verified a metered electric-cooking project could review the checklist and the procedure before the package is used on a live verification.

# 8. Versions, licence and custody

The source files are kept in a public repository with numbered releases, at https://github.com/CarbonMarketsHQ/ecooking-algorithm-validation, and a two-minute walkthrough video is at https://youtu.be/XdtgzHzi5LY. The document, the website and the runner are built from a release, so a VVB citing vector L1-05 can state the release it ran. A vector is never changed in place: a correction produces a new version of the vector and a new release, with the change recorded in the changelog.

The text, checklist, procedure and vectors are offered under Creative Commons Attribution 4.0, and the code under MIT. CarbonMarketsHQ maintains the package. Because CarbonMarketsHQ also develops software that can be tested against it, changes to expected outputs and to the proposed pass marks are decided by a review group that includes a crediting programme or VVB, and developers. A new or corrected expected output needs two independent hand calculations, at least one of them by someone outside CarbonMarketsHQ. The repository can move to a neutral custodian when one is agreed.

# 9. Declaration of generative AI use

During the preparation of this package the author used generative AI to analyse the methodology text and the GS11817 records, to draft vector cases and their hand calculations, to write the build, check and runner scripts and to revise text. Every expected output was checked line by line, and the check script described in Section 4.1 re-evaluated all hand arithmetic. The author reviewed and edited all content and takes full responsibility for the analysis, findings and any errors.

# References

::: references

# Annex A. Digital evidence package with clause anchors

The items and their wording are the study's (Prajapati et al., 2026, Section 4.2.5, Table 11). This package adds a column linking each item to its clause, and four project documents, P2 to P5, beside the monitoring plan (P1) that MECD already requires (§14.1.1). "No clause" means that no clause in MECD or the Gold Standard pilot documents asks for the item. "GS consultation" refers to Gold Standard's draft requirements for digital MRV solutions, not adopted.

::: table evidence

# Annex B. GS11817 against the checklist

Positions are taken from the public record only. GS11817 applied MECD v1.1, so Required rows are shown for comparison.

::: table gs11817-checklist

# Annex C. Vector specifications

::: vectors-full
