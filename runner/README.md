# Conformance runner

The runner feeds the test vectors in `vectors/` to a calculation engine, compares what the
engine returns with the expected outputs worked by hand, and writes a conformance report. It
is written for two readers: the developer of software that computes carbon credits from
electric-cooking meter data under MECD, and the verifier (VVB) who witnesses a run of that
software.

The runner never computes an expected value. It reads them from the vectors, so a report
says only whether the engine agrees with the hand-worked cases under the choices the
developer declared.

## Installing

The runner needs Python 3.11 or later. From the root of this repository:

```
pip install -e .
python -m ecooking_validation --version
```

Every command looks for the suite (the folder holding `VERSION`, `vectors/` and `schema/`)
from the working directory upwards. Pass `--suite DIR` to use a copy held elsewhere.

## Running the suite on your own system

A self-test run takes four steps.

1. Write the declarations file. MECD leaves some choices to the developer, and some clauses
   can be read more than one way, so many cases give their expected output under a stated
   choice. Print a template for the methodology version your engine computes:

   ```
   python -m ecooking_validation declarations-template --version 2.1 > declarations.json
   ```

   The template lists every declaration the vectors use. For each one the `guide` gives its
   meaning in each vector, the options the vectors list and the exact values the cases
   assume. Declarations that the methodology version itself settles (for example
   `cap_in_method_2` in MECD v2.1) are marked in the guide and left out of `declarations`,
   because the runner applies the settled value. Fill in `implementation` with the engine's
   name, its version and a build hash such as a git commit or an image digest. Then give each
   declaration the value your engine uses. A value of `null` means not declared. The file may
   be JSON or YAML and is checked against `schema/declarations.schema.json`. The runner
   ignores the `guide`.

2. Write an adapter that passes one case to your engine and returns its outputs (see "The
   adapter contract" below).

3. Run the suite:

   ```
   python -m ecooking_validation run --declarations declarations.json \
       --adapter "cmd:./my-engine --case-from-stdin" --out report.json
   ```

   Add `--layer 1` or `--layer 2` where the engine handles only one step (see "Which cases
   run").

4. Render the report:

   ```
   python -m ecooking_validation report report.json --format md > report.md
   ```

Self-test is the default mode. It shows the expected values for every case, so a developer
can see what each case asks for. To look at the cases before writing an adapter, export them
as JSON files, one per case:

```
python -m ecooking_validation export --out cases/ --with-expected
```

This writes `cases/<case-id>.json` (what the adapter will receive), `expected/<case-id>.json`
(the expected outputs and the known wrong outputs, written only with `--with-expected`) and
`index.json` (the list of cases and the suite release). The output folder must be new or
empty, so that expected outputs from an earlier export cannot sit beside cases exported
without them.

## Witnessed sessions

In a witnessed session the verifier runs the suite, or watches it run, and keeps the report as
evidence. The developer supplies the declarations file and the adapter for the build under
assessment. The verifier then:

1. checks out the suite release to be used and confirms that `vectors/` has no local changes,
2. records the SHA-256 of the declarations file before the run (the report repeats it),
3. runs the suite in witnessed mode,
4. keeps `report.json` and renders it with `report --format md` for the verification report.

```
python -m ecooking_validation run --declarations declarations.json \
    --adapter "cmd:./my-engine --case-from-stdin" --mode witnessed --out report.json
```

Witnessed mode follows NIST's Automated Cryptographic Validation Protocol (ACVP): the report
shows expected values only for the cases that failed. For a passing case it records what the
engine returned and the verdict.

The report identifies everything the run depended on: the suite release and git commit, a
SHA-256 over the vector files, whether the vectors differed from that commit, the runner
version, the engine's name, version and build hash, the methodology version, the layers under
test, the SHA-256 of the declarations file, the adapter, the mode and the UTC time of the run. A verifier citing a
result should give the case ID, the vector version and the suite release, for example
"L1-05c, L1-05 v1.0.0, release 1.0.0".

An engine could be tuned to recognise the published inputs. The README at the root of the
repository explains how a verifier draws fresh instances of a vector with its own seed. The
runner does not draw them.

## The adapter contract

An adapter connects the runner to the engine. It is called once per applicable case, in one
of two forms.

`cmd:<shell command>` runs the command through the shell for each case. The command reads one
case document as JSON on standard input and prints one JSON object of outputs on standard
output. Standard error is kept only if the command fails. Each call may take up to 60 seconds,
which `--timeout SECONDS` changes.

`py:<module>:<function>` imports the module and calls the function with the case document as
a dict. The function returns a dict of outputs. The module must be importable, for example
through `PYTHONPATH`.

The case document is the same as the file that `export` writes:

| Field | Contents |
| --- | --- |
| `vector_id`, `vector_version`, `case_id` | Identify the case |
| `status` | `fixed`, `declared` or `proposal`, as defined in `schema/vector.schema.json` |
| `layer` | 1 for raw telemetry to device energy, 2 for device energy to emission reductions |
| `methodology`, `method` | The methodology name, and the quantification method where the vector names one |
| `versions` | The methodology versions the case applies to |
| `description` | What the case sets up |
| `declared` | The declaration values the case assumes, which are the values in force when it runs |
| `input` | The case's inputs |
| `parameters` | The vector's shared inputs. A key in `input` overrides the same key here |
| `tolerance` | The vector's absolute tolerance for decimal outputs, with its note |
| `outputs` | The names of the outputs the case checks |

The output object must use the names listed in `outputs`. Where an expected output is a word
or a phrase (a gap treatment such as `exclude`, the reason given for a flag, an error message),
the adapter must return the vector's wording exactly. Translating the engine's own codes into
that wording is the adapter's job. The engine may return more outputs than the case checks,
and the runner ignores the extra ones.

A failed call is recorded against the case and the run continues. A call fails on a non-zero
exit status, a timeout, standard output that is not JSON or a JSON value that is not an
object. A Python adapter also fails when the function raises an exception or returns a value
that cannot be written as JSON.

## Which cases run

A case is in scope when all three of these conditions hold:

- the declarations file names the vector's methodology,
- the declared methodology version is among those the case applies to (the case's
  `applies_to` list where it has one, the vector's `methodology.versions` otherwise),
- the vector's layer is among the layers under test.

Many systems split the calculation between components. One turns raw meter readings into
device energy (layer 1) and another turns device energy into emission reductions (layer 2).
Each component can be run against its own layer with `--layer 1` or `--layer 2`. Without the
option, both layers are under test. The report records the layers under test.

An in-scope case runs only if every declaration it assumes matches the value in force. That
value is the developer's declared value, or the value the vector settles for the methodology
version where it settles one. A settled value overrides the developer's, and the report warns
when the two differ. Strings must match exactly and numbers match by value. Any other JSON
value, such as a list, must be equal in full.

## Verdicts

Every case in the suite receives one verdict.

| Verdict | Meaning |
| --- | --- |
| `passed` | Every expected output is present and matches |
| `failed` | At least one expected output is present with a different value. The report lists each difference with the value expected and the value returned |
| `missing` | Every output that is present matches, but at least one expected output is absent |
| `error` | The adapter call failed |
| `not-applicable` | The case assumes a declaration value other than the one in force. The report names the declaration |
| `undeclared` | The case assumes a declaration the developer did not give and the vector does not settle. The developer has to declare the value for the case to run, so the report lists it as a finding |
| `out-of-scope` | The case belongs to another methodology, another methodology version or a layer not under test. The report gives the reason. It shows no expected values for these cases in either mode |

When a case fails or has missing outputs, the runner checks the case's `detects` list, which
records the outputs that known wrong implementations produce. If every output in an entry
matches what the engine returned, the report names that known error.

Outputs are compared key by key over the expected outputs:

- A decimal number must be within the vector's absolute tolerance, inclusive.
- A whole number in the vector (a count of days, readings or credits, or an hour) must match
  exactly.
- Booleans, strings and nulls must match exactly, with the same JSON type, so `true` does not
  match `1`.
- Lists must have the same length and are compared item by item, in order.
- Objects are compared over the expected keys only, at every level.

A value that JSON cannot hold, such as NaN, never matches. The report records it as the
string `"NaN"`.

## The conformance report

`run` validates the report against `schema/conformance-report.schema.json` before writing it.
Besides the identifying fields listed under "Witnessed sessions" and the layers under test,
it holds the result of every case in the suite and counts by verdict and by case status.
`counts.total` covers every case and `counts.in_scope` excludes the out-of-scope ones. It also
lists the declarations that cases needed and the developer did not give (`undeclared`), and
the declaration options not tested (`not_tested`). That last list groups the not-applicable
cases by the declaration value they assume, so a reader can see which interpretations of the
methodology the run did not exercise. `warnings` records declared names that no vector uses,
declared values outside the options the vectors list, and declared values that a settled
value overrode.

`run` exits with status 0 when every case in scope passed or was not applicable. It exits with
status 1 when any case failed, had missing outputs, ended in an error or was undeclared.
Out-of-scope cases never affect the status.
Status 2 means the run could not start or the report could not be written, because the suite,
the declarations file or the adapter specification could not be used.

## Development

```
pip install -e ".[dev]"
ruff check
ruff format --check
mypy
pytest
```

The tests in `runner/tests/` use adapters that exist only to test the runner.
`echo_adapter.py` reads the expected outputs from an export and returns them, so every
applicable case passes. `wrong_adapters.py` spoils the expected outputs on purpose, either by
adding 1 to every number or by returning a known wrong output from the case's `detects` list.
None of them computes anything, and a report produced with them says nothing about any
software.

The runner is code and is offered under the same terms as the other scripts in this
repository (see `LICENSE-CODE`).
