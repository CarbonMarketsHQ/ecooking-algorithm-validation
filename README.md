# Validating metered electric-cooking calculations

[![Watch the two-minute walkthrough](doc/images/walkthrough-poster.png)](doc/video/walkthrough.mp4)

Electric cookstoves that meter their own use can earn carbon credits. Software turns the meter
readings into energy used, and the energy into emission reductions. Gold Standard's methodology
for metered cooking devices (MECD, versions 2.0 and 2.1) asks the verifier to validate that
software, but does not say what to look at, how to test it or what counts as a pass.

This package is one way to do it. It gives you test cases whose answers were worked out by hand
from the methodology, a runner that tests any system against them, a checklist of what to ask
for, and a step-by-step procedure for the verifier. The same test can be run by the people who
build the software, the verifiers who check it and the programmes that set the rules.

## Who it is for

| You are | You can use it to |
|---|---|
| A project developer or dMRV provider | Test your calculation before a verification, see where the methodology leaves you a choice, and give the verifier a conformance report. |
| A verifier (VVB) | Witness a run with the answers hidden, recalculate a sample of devices yourself, and grade the system against the checklist. |
| A crediting programme or standard setter | Adopt a ready-made test for algorithm validation, and see the 11 points where MECD v2.1 can still be read two ways. |

## What is in the package

| Folder | What it holds |
|---|---|
| [`vectors/`](vectors/) | 17 test vectors with 44 cases. Each case gives the inputs, the expected outputs and the hand calculation behind them. |
| [`runner/`](runner/) | A command-line tool that sends each case to your system through a small adapter and writes a conformance report. |
| [`checklist/`](checklist/) | 36 requirements from the meter to the registry, each with the evidence to ask for, a test and a proposed pass mark. |
| [`procedure/`](procedure/) | Five steps for the verifier, with proposed values for the pass mark, the sample size and when to re-test. |
| [`demonstration/`](demonstration/) | The result of GS11817, the first fully digital cookstove issuance under Gold Standard, recomputed from its public record, and a run against an open-source MECD v2.0 implementation. |
| [`examples/demo/`](examples/demo/) | A stand-in engine and a declarations file, so you can see a full run before writing your own adapter. |
| [`doc/`](doc/) | The full package document and the walkthrough video. |

## See it run

You need Python 3.11 or later. From the root of this repository:

```
pip install -e .
python -m ecooking_validation export --out demo-cases --with-expected
python -m ecooking_validation run --declarations examples/demo/declarations.json \
    --adapter "cmd:python examples/demo/demo_engine.py demo-cases" --out demo-report.json
python -m ecooking_validation report demo-report.json --format md > demo-report.md
```

The stand-in engine computes nothing. It answers each case from the expected outputs, and on one
case it makes a common mistake on purpose: it adds up every hourly reading without checking the
stove's limit. The demo declarations leave one choice blank and pick one reading out of two on
several others, so the run shows every kind of result.

![A demo run: the terminal summary and the conformance report](doc/images/demo-run.png)

The report names the mistake, because the test case records what that wrong calculation
produces. It also lists the choice still to be made. The run ends with exit status 1, as it
would in a CI pipeline, because a case failed and a declaration is missing. `demo-report.md`
holds the full report, with a line for every case. To run the demo again, delete `demo-cases/`
first, because the export needs a new or empty folder.

## Reading the results

| Verdict | What it means | What to do |
|---|---|---|
| Passed | Your output matches the hand-worked answer. | Nothing. |
| Failed | An output differs. Where it matches a known mistake, the report names it. | Fix the calculation, or check that your declaration says what the system does. |
| Missing | An expected output was not returned. | Return every output the case asks for. |
| Error | The adapter call failed. | Check the adapter. |
| Not applicable | The case tests a reading of the methodology you did not choose. | Nothing. The report lists the readings your run did not test. |
| Undeclared | The case needs a choice you have not declared. | Declare it. A verifier records an undeclared choice as a finding. |
| Out of scope | The case is for another methodology version, or for a layer you are not testing. | Nothing. |

## Test your own system

1. Print a declarations file for your methodology version and fill it in. MECD leaves some
   choices to the developer, and some clauses can be read two ways, so many cases give their
   answer under a stated choice.

   ```
   python -m ecooking_validation declarations-template --version 2.1 > declarations.json
   ```

2. Write an adapter: a command or a Python function that takes one case as JSON, passes its
   inputs to your system and returns the outputs. The runner never sees your code.
3. Run the suite with your adapter in place of the demo engine.
4. Read the report, fix what failed, declare what is missing, and run again.

If your system splits the work, test each part on its own layer: `--layer 1` for raw readings
to device energy, `--layer 2` for device energy to emission reductions. The
[runner guide](runner/README.md) covers the adapter contract, which cases run, every verdict
and the report format.

## How a verifier uses it

The procedure has five steps. The verifier freezes the versions of everything that can change
the credited quantity, runs the test cases in witnessed mode, where expected values are shown
only for failing cases, and adds fresh cases the developer has not seen. It then recalculates a
random sample of devices from their raw readings (the package proposes 60), decides against the
pass mark, and re-tests when the system changes. The [package document](doc/package.md) sets out each step,
the checklist and the reasoning behind the proposed values.

## How the test cases are built

Every expected output was worked out by hand from the methodology, never taken from software. A
case is marked `fixed` when the methodology fixes the answer, `declared` when the answer follows
from a choice the developer declares, and `proposal` when it tests a requirement the package
proposes. A case that applies to only one version of MECD says so.

`build/check_vectors.py` re-evaluates every line of hand arithmetic and checks that each
expected output matches the calculation that states it. It checks arithmetic, not
interpretation, so a reading of a clause can still be wrong. Corrections are welcome.

## Status

Release 1.0.0, for MECD v2.0 and v2.1. The pass marks and procedure values are proposals for
consultation, and no crediting programme has adopted them yet. Gold Standard's requirements
for digital MRV solutions are cited from the draft put to public consultation on 22 October
2026, which is not adopted.

## Building the document and website

```
pip install pyyaml jsonschema python-docx
python3 build/check_vectors.py      # schema validation and arithmetic re-check
python3 build/build.py              # dist/ecooking-algorithm-validation.docx and dist/site/
```

The document and the website are generated from the same source files, so a clause reference
is right in both or wrong in both.

## Versions, citing and contributing

Releases are tagged `vMAJOR.MINOR.PATCH`. A vector is never changed in place: a correction gives
it a new version and the package a new release, recorded in [`CHANGELOG.md`](CHANGELOG.md).
When you cite a result, give the case, the vector version and the release, for example
"L1-05c, L1-05 v1.0.0, release 1.0.0". See [`CITATION.cff`](CITATION.cff).

Corrections and new test cases are welcome as issues or pull requests. A new case needs a
clause or a public record behind it, and its expected outputs must be worked out independently
of any software. [`GOVERNANCE.md`](GOVERNANCE.md) explains how changes to expected outputs and
pass marks are decided.

## Licence

Text, checklist, procedure and vectors: Creative Commons Attribution 4.0 International
([`LICENSE`](LICENSE)). Code: MIT ([`LICENSE-CODE`](LICENSE-CODE)). Methodology extracts quoted
in the vectors remain Gold Standard's. GS11817 records are cited from the Gold Standard assurance
platform and registry and from Hedera mainnet, and are not redistributed here.

---

<p>
  <img src="doc/images/cmhq.png" alt="CarbonMarketsHQ" height="44">
  &nbsp;&nbsp;&nbsp;&nbsp;
  <img src="doc/images/mecs-ukid.png" alt="Modern Energy Cooking Services and UK International Development" height="52">
</p>

Developed by CarbonMarketsHQ with support from the Modern Energy Cooking Services (MECS)
programme.
