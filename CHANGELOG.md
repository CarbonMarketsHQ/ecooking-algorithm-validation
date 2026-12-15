# Changelog

## Unreleased

- Walkthrough video with subtitles and narration transcript (`doc/video/`), carrying the OpenCook mark.
- README rewritten for developers, verifiers and programmes, with a demo run (`examples/demo/`).
- Package document links the repository and the walkthrough video on YouTube.
- Package document cut from 44 pages to ten, after an independent review: the procedure is described once, the checklist, vector and drafting-question tables are shortened, and the full checklist, evidence package and vector specifications are left to the source files and the final report. A designed PDF in the final report's design is built by `build/build_pdf.py` and kept in `doc/`.
- Package document edited for readability: plainer executive summary, the two calculation steps named layer 1 and layer 2 throughout, and clause interpretations no longer called readings.

## 1.0.0, December 2026

First release. Built on the study's final report (version 1.3, published by MECS on
11 December 2026), MECD v2.1 and Gold Standard's consultation draft on requirements for digital
MRV solutions.

- Checklist rebuilt on the final report's 36 requirements (Table 17), with its status words
  and clauses of the consultation draft. Evidence items renumbered as in the report (1.1 to 2.6),
  with four project documents added (P2 to P5).
- Every vector applies to MECD v2.0 and v2.1. Each case carries a status (fixed, declared or
  proposal), and cases for one version only carry `applies_to`.
- New cases: L2-05e (zero baseline under v2.1) and L2-10 (the downward adjustment factor by
  vintage). L2-05c applies only to v2.0. Q09 is recorded as resolved in v2.1 (§7.4.3.1).
- Runner and conformance report.
- Procedure aligned with the final report's Section 4.2.2, with the Article 6.4 acceptance
  sampling as a cross-check on the production sample and the consultation draft's change plan
  in the re-test triggers.
- Copyright named as Loughborough University. Governance file added.

## 0.1.0, 12 October 2026 (draft, not tagged)

First draft for review by the study team.

- Graded checklist of 23 rows, built on Workstream C, Table 6.
- Digital evidence package from Workstream B, Section 3.5, with clause anchors.
- 16 test vectors, 41 cases, each at version 1.0.0.
- Determination procedure with proposed parameters.
- Demonstration: GS11817 recomputation (hand, Gold Standard tool and digital methodology agree on 1,667.833 tCO2e); run against the open-source MECD v2.0 implementation at commit f30be5b (7 pass, 9 fail, 25 not expressible).
- Pre-release correction: L1-03b, diagnostic value for summed conflicting values corrected from 4.9 to 5.9 kWh.
