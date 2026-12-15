# Demo run

A stand-in engine and a declarations file, so you can see what a run and a conformance report
look like before you write an adapter for your own system.

`demo_engine.py` is not a calculation engine. It answers each case from the expected outputs
exported by the runner, and on case L1-01a it makes a common mistake on purpose: it adds up
every hourly reading without checking the stove's limit. `declarations.json` declares MECD v2.1,
leaves `percentile_basis` blank and picks one reading where the methodology allows two. The run
therefore shows a pass, a failure the report names, cases that need a missing declaration, and
cases that test a reading the demo did not choose.

From the root of the repository:

```
pip install -e .
python -m ecooking_validation export --out demo-cases --with-expected
python -m ecooking_validation run --declarations examples/demo/declarations.json \
    --adapter "cmd:python examples/demo/demo_engine.py demo-cases" --out demo-report.json
python -m ecooking_validation report demo-report.json --format md > demo-report.md
```

Expected summary:

```
42 cases in scope: 27 passed, 1 failed, 0 missing, 0 error, 12 not-applicable, 2 undeclared, 2 out-of-scope
```

A report produced with the demo engine says nothing about any real software. To test your own
system, replace the engine with an adapter that calls it (see `runner/README.md`).
