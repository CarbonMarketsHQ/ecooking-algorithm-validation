# Validating metered electric-cooking calculations

A method for verifiers (VVBs) to validate the software that turns meter readings from electric
cooking devices into carbon credits under Gold Standard's methodology for metered and measured
energy cooking devices (MECD, versions 2.0 and 2.1), with test vectors whose expected outputs
are worked by hand from the methodology.

MECD requires the verifier to validate the algorithms that convert raw meter telemetry into
energy (§14.4.2.3) and the scripts that aggregate it (§14.1.3(e)), but does not say what to
examine, how to test it or what counts as a pass. This package proposes an answer, as the
methodology annex that recommendation R1 of the study *The end-to-end digital value chain of an
eCooking carbon credit* (Prajapati, Costenoble and Perros, 2026) asks crediting programmes to
specify:

- `checklist/`: a graded checklist of the study's 36 requirements from the device to the
  registry, each with its status (Required, Conditional or Proposed), evidence items, a test and
  a proposed acceptance criterion, graded on four dMRV levels;
- `vectors/`: 17 test vectors with 44 cases, in two layers: raw telemetry to device energy, and
  device energy to emission reductions;
- `runner/`: a runner that tests any system against the vectors through an input and output
  contract and writes a conformance report;
- `procedure/`: a five-step determination procedure with proposed values for the acceptance
  threshold, production sample, treatment of failed cases and re-test triggers;
- `demonstration/`: a recomputation of the GS11817 result from its public record, and a run of
  the vectors against the open-source MECD v2.0 implementation;
- `doc/`: the source of the package document, built with the website from the files above, and
  a walkthrough video.

## Status

Release 1.0.0. The checklist's acceptance criteria and the procedure's parameters are proposals
for consultation. No crediting programme has adopted them. Gold Standard's requirements for
digital MRV solutions are cited from the draft put to public consultation on 22 October 2026,
which is not adopted.

## Walkthrough video

`doc/video/walkthrough.mp4` (2 minutes 25 seconds, subtitles burned in) explains what the package
is, why it exists, how to use it and how to read the results, for readers who will not run it
themselves. The subtitles are also in `doc/video/walkthrough.srt` and the narration in
`doc/video/transcript.md`.

## Using the vectors

Each file in `vectors/` validates against `schema/vector.schema.json`. A case gives the input,
the choices the developer has declared, the expected output and the hand calculation that
produced it. Each case has a status: `fixed` (the methodology fixes the expected output),
`declared` (it follows a value or reading the developer declares) or `proposal` (it tests a
requirement the study proposes). A case that applies to only one methodology version says so in
`applies_to`, and a declaration that a later version settles records the settled value.

Expected outputs never come from an implementation. They were worked by hand from the
methodology text. `build/check_vectors.py` re-evaluates every line of the hand arithmetic and
confirms each expected output matches the calculation that states it. It knows nothing of the
methodology, so it catches arithmetic slips, not errors of interpretation.

To test a system, write a small adapter that takes one case as JSON and returns its outputs,
fill in a declarations file, and run the runner. See `runner/README.md`.

To draw fresh instances of a vector, vary the inputs its `randomisation.vary` section lists,
work the expected outputs from the methodology, and check that `randomisation.invariant`
holds. Record the seed. A generator that does this is planned for release 1.1.

## Building

```
pip install pyyaml jsonschema python-docx
python3 build/check_vectors.py      # schema validation and arithmetic re-check
python3 build/build.py              # dist/ecooking-algorithm-validation.docx and dist/site/
```

The document and the website are generated from the same source files, so a clause reference
is correct in both or wrong in both.

## Versions and citation

Releases are tagged `vMAJOR.MINOR.PATCH`. A vector is never changed in place: a correction
gives the vector a new version and the package a new release, recorded in `CHANGELOG.md`. A
verifier citing a vector in a report should give the vector ID, its version and the package
release, for example "L1-05 v1.0.0, release 1.0.0". See `CITATION.cff`.

Corrections and new vectors are welcome as issues or pull requests. A proposed vector needs a
clause or a public record behind it, and its expected outputs must be worked independently of
any implementation. Expected outputs and proposed pass marks are decided by a steering group
outside CarbonMarketsHQ, because CarbonMarketsHQ also develops software tested against the
package. See `GOVERNANCE.md`.

## Copyright, licence and funding

Copyright © 2026 Loughborough University. CarbonMarketsHQ prepared the package for Loughborough
University under the Modern Energy Cooking Services (MECS) programme, and maintains it.

Licences, pending Loughborough University's permission to publish: text, checklist, procedure
and vectors under Creative Commons Attribution 4.0 International (CC BY 4.0), see `LICENSE`.
Scripts in `build/` and `demonstration/` under MIT, see `LICENSE-CODE`.

MECS is funded by the UK government's Foreign, Commonwealth & Development Office (FCDO) through
its Global Research and Technology Development (GRTD) portfolio, and forms part of the UK's
Ayrton Fund. The views expressed here are those of the authors and do not necessarily reflect
the official policy or positions of the UK government's FCDO or its partners.

Methodology extracts quoted in the vectors remain Gold Standard's. Records of the GS11817
project are cited from the Gold Standard assurance platform and registry and from Hedera
mainnet, and are not redistributed here.
