"""The report schema, and the Markdown rendering."""

from __future__ import annotations

import copy
import json
from typing import Any

import pytest

from ecooking_validation.adapters import load_adapter
from ecooking_validation.report_md import render
from ecooking_validation.run import ReportError, dump_report, run_suite, validate_report, write_report
from ecooking_validation.suite import Suite

from conftest import TYPICAL_2_0, LoadDeclarations


@pytest.fixture
def witnessed_report(suite: Suite, declarations_for: LoadDeclarations, expected_env: Any) -> dict[str, Any]:
    adapter = load_adapter("py:wrong_adapters:first_known_error")
    return run_suite(suite, declarations_for("2.0", TYPICAL_2_0), adapter, mode="witnessed")


def test_report_validates(suite: Suite, witnessed_report: dict[str, Any]) -> None:
    validate_report(witnessed_report, suite)


@pytest.mark.parametrize(
    "spoil",
    [
        pytest.param(lambda r: r.pop("mode"), id="no mode"),
        pytest.param(lambda r: r["suite"].pop("release"), id="no suite release"),
        pytest.param(lambda r: r["implementation"].pop("build_hash"), id="no build hash"),
        pytest.param(lambda r: r["declarations"].update(sha256="abc"), id="bad sha256"),
        pytest.param(lambda r: r.update(generated_at="14 December 2026"), id="bad timestamp"),
        pytest.param(lambda r: r["results"][0].update(verdict="unknown"), id="bad verdict"),
        pytest.param(lambda r: r["counts"]["by_verdict"].pop("undeclared"), id="count missing"),
        pytest.param(lambda r: r.update(extra=1), id="unknown key"),
        pytest.param(lambda r: r.pop("scope"), id="no scope"),
        pytest.param(lambda r: r["scope"].update(layers=[3]), id="unknown layer"),
        pytest.param(lambda r: r["results"][0].update(verdict="out-of-scope"), id="out of scope without reason"),
        pytest.param(
            lambda r: r["results"][0].update(verdict="out-of-scope", out_of_scope_because="layer 1", output={}),
            id="out of scope with output",
        ),
    ],
)
def test_report_schema_rejects_bad_reports(suite: Suite, witnessed_report: dict[str, Any], spoil: Any) -> None:
    report = copy.deepcopy(witnessed_report)
    spoil(report)
    with pytest.raises(ReportError):
        validate_report(report, suite)


def test_schema_forbids_expected_values_on_passing_cases_when_witnessed(
    suite: Suite, witnessed_report: dict[str, Any]
) -> None:
    report = copy.deepcopy(witnessed_report)
    passed = next(r for r in report["results"] if r["verdict"] == "passed")
    passed["expected"] = {"energy_recorded_kwh": 1.0}
    with pytest.raises(ReportError):
        validate_report(report, suite)
    report["mode"] = "self-test"
    validate_report(report, suite)


def test_write_report_refuses_an_invalid_report(suite: Suite, witnessed_report: dict[str, Any], tmp_path: Any) -> None:
    report = copy.deepcopy(witnessed_report)
    report.pop("counts")
    out = tmp_path / "report.json"
    with pytest.raises(ReportError):
        write_report(report, suite, out)
    assert not out.exists()


def test_dump_is_strict_json(witnessed_report: dict[str, Any]) -> None:
    assert json.loads(dump_report(witnessed_report)) == witnessed_report


def test_markdown_summary(witnessed_report: dict[str, Any]) -> None:
    text = render(witnessed_report)
    assert text.startswith("# Conformance report: runner-test 0.0.0")
    assert "| Mode | witnessed |" in text
    assert (
        "| Layers under test | 1 (raw telemetry to device energy) and 2 (device energy to emission reductions) |"
        in text
    )
    assert "## Cases that did not pass" in text
    assert "### L1-01a (L1-01 v1.0.0): failed" in text
    assert "Matches the known error: All readings summed without a ceiling check" in text
    assert "## Declaration options not tested" in text
    assert "## All cases" in text
    for result in witnessed_report["results"]:
        assert f"| {result['case_id']} |" in text
    assert "\u2014" not in text  # no em dash
    assert "\u2013" not in text  # no en dash
