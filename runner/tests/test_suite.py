"""The runner handles any vector that validates against the vector schema, including
YAML that reads as dates or integer keys, and declarations that are not plain strings."""

from __future__ import annotations

import json
import shutil
from pathlib import Path
from typing import Any

import pytest

from ecooking_validation.adapters import PythonAdapter
from ecooking_validation.declarations import load_declarations, template
from ecooking_validation.export import export
from ecooking_validation.run import run_suite, validate_report
from ecooking_validation.suite import Suite, SuiteError, load_suite

from conftest import REPO_ROOT, declarations_document

SYNTHETIC = """\
id: L1-99
version: 1.0.0
title: Synthetic vector for testing the runner
layer: 1
basis: proposal
tests: Not a real test. It exercises the runner only.
methodology: {name: MECD, versions: ["2.0"]}
clauses: [{ref: none, text: none}]
sources: [{id: none, locator: none}]
declarations:
  - name: name with spaces
    meaning: A declaration whose name is not an identifier.
  - name: window
    meaning: A declaration whose value is a list.
cases:
  - id: L1-99a
    status: declared
    description: An unquoted date, integer keys and a null.
    declared: {"name with spaces": chosen, window: [1, 2]}
    input: {date: 2024-01-23, by_year: {2025: 0.5}}
    expected: {first_day: 2024-01-23, by_year: {2025: 0.5}, nothing: null}
    working: ["none"]
tolerance: {absolute: 0.001}
randomisation: {vary: [none], invariant: none}
checklist_rows: [1]
"""


@pytest.fixture
def synthetic_suite(tmp_path: Path) -> Suite:
    root = tmp_path / "suite"
    (root / "vectors").mkdir(parents=True)
    shutil.copytree(REPO_ROOT / "schema", root / "schema")
    (root / "VERSION").write_text("9.9.9\n")
    (root / "vectors" / "L1-99-synthetic.yaml").write_text(SYNTHETIC)
    return load_suite(root)


def echo(case: dict[str, Any]) -> dict[str, Any]:
    """Test use only: returns what the synthetic case expects."""
    return {"first_day": "2024-01-23", "by_year": {"2025": 0.5}, "nothing": None}


def test_yaml_values_become_json_values(synthetic_suite: Suite, tmp_path: Path) -> None:
    [case] = synthetic_suite.cases
    assert case.input == {"date": "2024-01-23", "by_year": {"2025": 0.5}}
    assert case.expected["first_day"] == "2024-01-23"
    export(synthetic_suite, tmp_path / "out", with_expected=True)
    document = json.loads((tmp_path / "out" / "cases" / "L1-99a.json").read_text())
    assert document["input"]["by_year"] == {"2025": 0.5}
    assert document["parameters"] == {}


@pytest.mark.parametrize(("window", "verdict"), [([1, 2], "passed"), ([1, 3], "not-applicable")])
def test_unusual_declarations(synthetic_suite: Suite, tmp_path: Path, window: list[int], verdict: str) -> None:
    path = tmp_path / "declarations.json"
    values = {"name with spaces": "chosen", "window": window}
    path.write_text(json.dumps(declarations_document("2.0", values)))
    report = run_suite(synthetic_suite, load_declarations(path, synthetic_suite), PythonAdapter("echo", echo))
    validate_report(report, synthetic_suite)
    assert report["suite"]["release"] == "9.9.9"
    assert report["suite"]["commit"] is None or isinstance(report["suite"]["commit"], str)
    assert report["results"][0]["verdict"] == verdict
    if verdict == "not-applicable":
        assert report["not_tested"][0]["option"] == [1, 2]


def test_template_lists_unusual_declarations(synthetic_suite: Suite) -> None:
    guide = template(synthetic_suite, "2.0")["guide"]
    assert guide["window"]["values_in_cases"] == [{"value": [1, 2], "cases": ["L1-99a"]}]


def test_invalid_vector_is_rejected(synthetic_suite: Suite) -> None:
    path = synthetic_suite.root / "vectors" / "L1-99-synthetic.yaml"
    path.write_text(SYNTHETIC.replace("layer: 1", "layer: 3"))
    with pytest.raises(SuiteError, match="does not match the vector schema"):
        load_suite(synthetic_suite.root)


def test_yaml_declarations_file(synthetic_suite: Suite, tmp_path: Path) -> None:
    path = tmp_path / "declarations.yaml"
    path.write_text(
        "methodology: {name: MECD, version: '2.0'}\n"
        "implementation: {name: x, version: '1', build_hash: abc}\n"
        "declarations: {name with spaces: chosen, window: [1, 2], unused_date: 2026-12-14}\n"
    )
    declarations = load_declarations(path, synthetic_suite)
    assert declarations.values["unused_date"] == "2026-12-14"
    report = run_suite(synthetic_suite, declarations, PythonAdapter("echo", echo))
    validate_report(report, synthetic_suite)
    assert report["results"][0]["verdict"] == "passed"
    assert any("unused_date is not used" in w for w in report["warnings"])
    json.dumps(report, allow_nan=False)
