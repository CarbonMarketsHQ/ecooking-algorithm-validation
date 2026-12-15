<img src="doc/images/opencook-mark.svg" alt="OpenCook" width="72">

# Validating metered electric-cooking calculations

[![Watch the two-minute walkthrough](doc/images/walkthrough-poster.png)](https://youtu.be/XdtgzHzi5LY)

Electric cookstoves that meter their own use can earn carbon credits. Software turns the meter
readings into energy used, and the energy into emission reductions. Gold Standard's methodology
for metered cooking devices (MECD, versions 2.0 and 2.1) asks the verifier to validate that
software, but does not say what to look at, how to test it or what counts as a pass.

This package is one way to do it. It has test cases whose answers were worked out by hand, a small program that runs those cases against your software and checks the
answers, a checklist that covers the whole chain from the meter to the registry, and a
step-by-step procedure for the verifier. It is independent of Gold Standard: its pass marks,
sample sizes and re-test rules are proposals, and no crediting programme has adopted them yet.

You do not need to install anything to read the checklist and the procedure. Start with the
video above, then the package document: a ten-page
[PDF](doc/validating-metered-electric-cooking-calculations.pdf), or the [same text on GitHub](doc/package.md).

## Who it is for

| You are | You can use it to |
|---|---|
| A project developer or digital MRV (dMRV) provider | Test your calculation before a verification, see where the methodology leaves you a choice, and give the verifier a test report. |
| A verifier (VVB) | Run the test cases yourself with the expected answers kept back, recalculate a sample of devices from their raw data, and grade the system against the checklist. |
| A crediting programme or standard setter | Use a ready-made test for algorithm validation, and see the [11 points where MECD v2.1 can still be interpreted two ways](doc/package.md#42-where-mecd-can-be-read-more-than-one-way). |

## What is in the package

| Folder | What it holds |
|---|---|
| [`vectors/`](vectors/) | The test cases: 17 test vectors, each covering one rule, with 44 cases between them. Each case gives the inputs, the expected outputs and the hand calculation behind them. |
| [`runner/`](runner/) | The runner, a command-line program that sends each case to your software and writes a test report (the conformance report). |
| [`checklist/`](checklist/) | 36 requirements from the meter to the registry, each with the evidence to ask for, a test and a proposed pass mark. |
| [`procedure/`](procedure/) | Five steps for the verifier, with proposed values for the pass mark, the sample size and when to re-test. |
| [`demonstration/`](demonstration/) | The emission reductions of GS11817, the first fully digital cookstove issuance under Gold Standard, recomputed from its public records, and a test run against open-source MECD v2.0 software. |
| [`examples/demo/`](examples/demo/) | A sample script and sample choices, so you can see a complete test run before connecting your own software. |
| [`doc/`](doc/) | The full package document and the walkthrough video. |

Four terms come up throughout:

- **Layer 1 and layer 2:** the two steps of the calculation. Layer 1 turns raw meter readings
  into each device's energy. Layer 2 turns device energy into emission reductions. They are
  tested separately, because they often run in different software.
- **Declarations:** the choices your software makes where MECD leaves the choice to the
  developer or can be interpreted two ways. You write them in a declarations file, and each
  case runs only if it matches your choices.
- **Adapter:** a short script you write that passes a case's inputs to your software and
  returns its outputs. The runner never sees your code.
- **Conformance report:** the runner's report, which records what was tested and gives every
  case a verdict.

## How a verifier uses it

1. **Freeze:** record the exact version of every piece of software, parameter table and
   document that can change the credited quantity.
2. **Run the test cases:** the developer runs them first and hands over the report. The verifier
   then runs them again, or watches them run, in witnessed mode, where the expected answers stay
   hidden unless a case fails. The verifier also adds fresh cases with new inputs the developer
   has not seen.
3. **Replay:** recalculate a random sample of devices from their raw data, independently of the
   developer's software. The package proposes 60 devices.
4. **Decide:** compare the results with the pass mark, and grade each stage of the chain
   against the checklist.
5. **Re-test on change:** check what changed during the monitoring period and that each change
   was re-tested.

The [package document](doc/package.md) explains each step and the reasoning behind the
proposed values.

## See it run

This section runs a short demo on your computer. If you only want to read the guidance, skip it.

You need Python 3.11 or later. Download or clone this repository, open a terminal in its
top-level folder, and run:

```
# install the runner
pip install -e .

# demo only: write out the cases with their answers, for the sample script to read
python -m ecooking_validation export --out demo-cases --with-expected

# run every case through the sample script
python -m ecooking_validation run --declarations examples/demo/declarations.json \
    --adapter "cmd:python examples/demo/demo_engine.py demo-cases" --out demo-report.json

# turn the report into a readable page
python -m ecooking_validation report demo-report.json --format md > demo-report.md
```

The sample script computes nothing. It answers each case from the expected outputs, and on one
case it makes a common mistake on purpose: it adds up every hourly meter reading without
checking the stove's maximum power. The sample choices are for MECD v2.1. They leave one
declaration blank and take one interpretation where MECD allows two, so the run shows five of
the seven possible verdicts, which are listed below.

![A demo run: the terminal summary and the conformance report](doc/images/demo-run.png)

The report names the mistake, because the test case records what that wrong calculation
produces. It also lists the declaration still to be made. Of the 44 cases, 42 apply to MECD
v2.1. The two that apply only to v2.0 are counted as out of scope. The `run` command
ends with exit status 1, which tells automated checks that something failed. `demo-report.md`
holds the full report, with a line for every case. To run the demo again, delete `demo-cases/`
first.

## Reading the results

| Verdict | What it means | What to do |
|---|---|---|
| Passed | Your output matches the hand-worked answer. | Nothing. |
| Failed | An output differs. Where it matches a known mistake, the report names it. | Fix the calculation, or check that your declarations describe what the software does. |
| Missing | An expected output was not returned. | Return every output the case asks for. |
| Error | The adapter failed to run. | Check the adapter. |
| Not applicable | The case tests an interpretation you did not choose. | Nothing. The report lists the interpretations your run did not test. |
| Undeclared | The case needs a declaration you have not made. | Make it. A verifier records an undeclared choice as a finding. |
| Out of scope | The case is for another version of MECD, or for a layer you are not testing. | Nothing. |

## Test your own system

1. Create a declarations file for your version of MECD and fill in your choices. The file lists
   every choice the cases use, with the options and what each means.

   ```
   python -m ecooking_validation declarations-template --version 2.1 > declarations.json
   ```

2. Write an adapter that calls your software. It can be a command that reads one case as JSON
   and prints the outputs, or a Python function.
3. Run the cases and render the report. You do not need the `export` step from the demo.

   ```
   python -m ecooking_validation run --declarations declarations.json \
       --adapter "cmd:./my-adapter" --out report.json
   python -m ecooking_validation report report.json --format md > report.md
   ```

4. Fix what failed, make the missing declarations, and run again.

If your software handles only one step, add `--layer 1` or `--layer 2`. The
[runner guide](runner/README.md) explains what the adapter receives and returns, which cases
run, every verdict and the report format.

## How the test cases are built

Every expected output was worked out by hand, from the methodology or, for the two cases marked
`proposal`, from a requirement the package proposes. None was taken from software. A case is
marked `fixed` when the methodology sets a single answer and `declared` when the answer depends
on a declaration. A case that applies to only one version of MECD says so.

To catch arithmetic slips, a check script (`build/check_vectors.py`) re-checks every line of
the hand calculations and confirms that each expected output matches its working. It checks
arithmetic, not interpretation, so a clause can still have been read wrongly. Corrections are
welcome.

## Status

Release 1.0.0, for MECD v2.0 and v2.1. The pass marks, sample sizes and re-test rules are
proposals for consultation, and no crediting programme has adopted them yet. Where the package
cites Gold Standard's requirements for digital MRV solutions, it refers to the draft put to
public consultation on 22 October 2026, which has not been adopted.

## Building the document and website

Only needed if you want to regenerate the Word document and the website yourself.

```
pip install pyyaml jsonschema python-docx
python build/check_vectors.py      # checks the file structure and re-checks the arithmetic
python build/build.py              # writes dist/ecooking-algorithm-validation.docx and dist/site/
pip install weasyprint
python build/build_pdf.py          # writes the designed PDF to dist/
```

The Word document, the website and the PDF are built from the same source files, so their clause
references always agree. The PDF uses the design of the study's final report (`build/design/`,
fonts under the SIL Open Font License).

## Versions, citing and contributing

Each release has a three-part version number, such as 1.0.0. A published test vector is never
edited: a correction gives it a new version and the package a new release, recorded in
[`CHANGELOG.md`](CHANGELOG.md). When you cite a result, give the case, the vector version and
the release, for example "L1-05c, L1-05 v1.0.0, release 1.0.0". The citation file is
[`CITATION.cff`](CITATION.cff).

Corrections and new test cases are welcome as GitHub issues or pull requests. A new case needs
a clause or a public record behind it, and its expected outputs must be worked out
independently of any software. [`GOVERNANCE.md`](GOVERNANCE.md) explains how changes to
expected outputs and pass marks are decided.

## Licence

Text, checklist, procedure and vectors: Creative Commons Attribution 4.0 International
([`LICENSE`](LICENSE)). Code: MIT ([`LICENSE-CODE`](LICENSE-CODE)). Methodology extracts quoted
in the vectors remain Gold Standard's. GS11817 records are cited from the Gold Standard
assurance platform and registry and from the Hedera public ledger, and are not copied here.

---

<p>
  <img src="doc/images/cmhq.png" alt="CarbonMarketsHQ" height="44">
  &nbsp;&nbsp;&nbsp;&nbsp;
  <img src="doc/images/mecs-ukid.png" alt="Modern Energy Cooking Services and UK International Development" height="52">
</p>

Developed by CarbonMarketsHQ with support from the Modern Energy Cooking Services (MECS)
programme.
