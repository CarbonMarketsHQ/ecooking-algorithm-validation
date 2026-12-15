# Demo run

A sample script and a sample declarations file, so you can see a test run and its conformance
report before you connect your own software. The terms used here are explained in the
[main README](../../README.md).

`demo_engine.py` computes nothing. It answers each case from the expected outputs that the
runner writes out, and on case L1-01a, a layer 1 case about the stove's maximum power, it makes
a common mistake on purpose: it adds up every hourly meter reading without checking that limit.

`declarations.json` declares MECD v2.1 and fills in a value for each choice the cases use. It
leaves one declaration blank: `percentile_basis`, which says which daily values the 25th
percentile used to fill data gaps is taken from. The run therefore shows a pass, a failure the
report names, cases that need the missing declaration, cases that test an interpretation the
demo did not choose, and two cases that apply only to MECD v2.0.

You need Python 3.11 or later. From the top-level folder of the repository:

```
pip install -e .
python -m ecooking_validation export --out demo-cases --with-expected
python -m ecooking_validation run --declarations examples/demo/declarations.json \
    --adapter "cmd:python examples/demo/demo_engine.py demo-cases" --out demo-report.json
python -m ecooking_validation report demo-report.json --format md > demo-report.md
```

The `run` command prints this summary and ends with exit status 1, because a case failed and a
declaration is missing:

```
42 cases in scope: 27 passed, 1 failed, 0 missing, 0 error, 12 not-applicable, 2 undeclared, 2 out-of-scope
```

The 44 cases are the 42 that apply to MECD v2.1 (27 + 1 + 12 + 2) and the two that apply only
to v2.0. To run the demo again, delete `demo-cases/` first.

A report produced with the sample script says nothing about any real software. To test your
own software, replace the sample script with an adapter that calls your software (see the
[runner guide](../../runner/README.md)).
