"""Runs with the test-only adapters: echo, deliberately wrong, and broken."""

from __future__ import annotations

import hashlib
import json
import sys
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest

from ecooking_validation.adapters import CommandAdapter, PythonAdapter, load_adapter
from ecooking_validation.compare import known_errors
from ecooking_validation.run import exit_status, run_case, run_suite, validate_report
from ecooking_validation.selection import Scope
from ecooking_validation.suite import Case, Suite

from conftest import TESTS_DIR, TYPICAL_2_0, LoadDeclarations, WriteDeclarations
from echo_adapter import adapt
from wrong_adapters import spoil

V20 = Scope("MECD", "2.0")


def contains_number(value: Any) -> bool:
    if isinstance(value, bool):
        return False
    if isinstance(value, int | float):
        return True
    if isinstance(value, list):
        return any(contains_number(v) for v in value)
    if isinstance(value, dict):
        return any(contains_number(v) for v in value.values())
    return False


def results_by_id(report: dict[str, Any]) -> dict[str, dict[str, Any]]:
    return {r["case_id"]: r for r in report["results"]}


@pytest.mark.usefixtures("expected_env")
@pytest.mark.parametrize("version", ["2.0", "2.1"])
def test_echo_passes_every_case_under_its_own_declarations(suite: Suite, version: str) -> None:
    echo = PythonAdapter("echo_adapter:adapt", adapt)
    ran = 0
    for case in suite.cases:
        if version not in case.versions:
            continue
        result = run_case(case, Scope("MECD", version), case.declared, echo, "self-test")
        assert result is not None
        assert result["verdict"] == "passed", result
        ran += 1
    assert ran == sum(1 for c in suite.cases if version in c.versions)


@pytest.mark.usefixtures("expected_env")
def test_echo_passes_every_applicable_case(suite: Suite, declarations_for: LoadDeclarations) -> None:
    report = run_suite(suite, declarations_for("2.0", TYPICAL_2_0), load_adapter("py:echo_adapter:adapt"))
    validate_report(report, suite)
    counts = report["counts"]["by_verdict"]
    assert counts["passed"] > 0
    assert counts["failed"] == counts["missing"] == counts["error"] == counts["undeclared"] == 0
    assert counts["passed"] + counts["not-applicable"] == report["counts"]["in_scope"]
    assert exit_status(report) == 0


def test_echo_through_a_command(suite: Suite, export_dir: Path, declarations_for: LoadDeclarations) -> None:
    command = f'"{sys.executable}" "{TESTS_DIR / "echo_adapter.py"}" "{export_dir}"'
    report = run_suite(suite, declarations_for("2.1", TYPICAL_2_0), CommandAdapter(command))
    validate_report(report, suite)
    assert report["counts"]["by_verdict"]["passed"] > 0
    assert exit_status(report) == 0


@pytest.mark.usefixtures("expected_env")
def test_plus_one_fails_every_case_with_a_number(suite: Suite, declarations_for: LoadDeclarations) -> None:
    report = run_suite(suite, declarations_for("2.0", TYPICAL_2_0), load_adapter("py:wrong_adapters:plus_one"))
    validate_report(report, suite)
    cases = {c.case_id: c for c in suite.cases}
    for result in report["results"]:
        if result["verdict"] in ("not-applicable", "out-of-scope"):
            continue
        if contains_number(cases[result["case_id"]].expected):
            assert result["verdict"] == "failed", result["case_id"]
            assert all(d["kind"] == "value" for d in result["differences"])
        else:
            assert result["verdict"] == "passed", result["case_id"]
    assert exit_status(report) == 1


def returning(output: dict[str, Any]) -> Callable[[dict[str, Any]], dict[str, Any]]:
    """A Python adapter function that returns a fixed output. Test use only."""

    def adapter(_case: dict[str, Any]) -> dict[str, Any]:
        return output

    return adapter


def detect_pairs(suite: Suite) -> list[tuple[Case, int]]:
    return [(c, i) for c in suite.cases for i in range(len(c.detects))]


@pytest.mark.parametrize("version", ["2.0", "2.1"])
def test_every_known_error_is_named(suite: Suite, version: str) -> None:
    named = 0
    for case, index in detect_pairs(suite):
        if version not in case.versions:
            continue
        detect = case.detects[index]
        adapter = PythonAdapter("spoiled", returning(spoil(case.expected, detect.output)))
        result = run_case(case, Scope("MECD", version), case.declared, adapter, "self-test")
        assert result is not None
        assert result["verdict"] in ("failed", "missing"), (case.case_id, detect.error)
        assert detect.error in result["known_errors"], (case.case_id, detect.error)
        named += 1
    assert named > 0


@pytest.mark.usefixtures("expected_env")
def test_first_known_error_is_named_in_a_full_run(suite: Suite, declarations_for: LoadDeclarations) -> None:
    adapter = load_adapter("py:wrong_adapters:first_known_error")
    report = run_suite(suite, declarations_for("2.0", TYPICAL_2_0), adapter)
    validate_report(report, suite)
    by_id = results_by_id(report)
    l1_01a = by_id["L1-01a"]
    assert l1_01a["verdict"] == "failed"
    assert l1_01a["known_errors"] == ["All readings summed without a ceiling check"]
    # L2-01b expects an error message. Its known error returns a number instead, so the
    # expected key is absent and the case is missing rather than failed.
    assert by_id["L2-01b"]["verdict"] == "missing"
    assert by_id["L2-01b"]["known_errors"] == ["Shares used without a check"]
    assert by_id["L1-01d"]["verdict"] == "passed"  # no detects, so nothing spoiled


def test_wrong_output_without_a_known_error_names_none(suite: Suite) -> None:
    case = next(c for c in suite.cases if c.case_id == "L1-01a")
    assert known_errors(case, {**case.expected, "energy_recorded_kwh": 5.0}) == []


def test_adapter_crash_is_an_error(suite: Suite, declarations_for: LoadDeclarations) -> None:
    report = run_suite(suite, declarations_for("2.0", TYPICAL_2_0), load_adapter("py:wrong_adapters:crash"))
    validate_report(report, suite)
    errors = [r for r in report["results"] if r["verdict"] == "error"]
    assert errors
    assert all("RuntimeError: deliberate failure" in r["error"] for r in errors)
    assert all("expected" in r for r in errors)  # self-test shows expected values


@pytest.mark.parametrize(
    ("command", "message"),
    [
        ("echo 'not json'", "not valid JSON"),
        ("echo '[1, 2]'", "not a JSON object"),
        ("echo oops >&2; exit 3", "exited with status 3: oops"),
    ],
)
def test_broken_command_is_an_error(suite: Suite, command: str, message: str) -> None:
    case = next(c for c in suite.cases if c.case_id == "L2-01a")
    result = run_case(case, V20, {}, CommandAdapter(command), "self-test")
    assert result is not None
    assert result["verdict"] == "error"
    assert message in result["error"]


def test_command_timeout_is_an_error(suite: Suite) -> None:
    case = next(c for c in suite.cases if c.case_id == "L2-01a")
    result = run_case(case, V20, {}, CommandAdapter("sleep 5", timeout=0.2), "self-test")
    assert result is not None
    assert result["verdict"] == "error"
    assert "timed out" in result["error"]


def test_nan_output_fails_and_report_stays_strict_json(suite: Suite) -> None:
    case = next(c for c in suite.cases if c.case_id == "L2-05e")
    output = {**case.expected, "BE_unc_t": float("nan")}
    result = run_case(case, Scope("MECD", "2.1"), case.declared, PythonAdapter("nan", returning(output)), "self-test")
    assert result is not None
    assert result["verdict"] == "failed"
    assert result["output"]["BE_unc_t"] == "NaN"
    json.dumps(result, allow_nan=False)


@pytest.mark.usefixtures("expected_env")
def test_witnessed_mode_hides_expected_values_for_passing_cases(
    suite: Suite, declarations_for: LoadDeclarations
) -> None:
    adapter = load_adapter("py:wrong_adapters:first_known_error")
    report = run_suite(suite, declarations_for("2.0", TYPICAL_2_0), adapter, mode="witnessed")
    validate_report(report, suite)
    assert report["mode"] == "witnessed"
    verdicts = {r["verdict"] for r in report["results"]}
    assert {"passed", "failed", "not-applicable"} <= verdicts
    for result in report["results"]:
        if result["verdict"] in ("failed", "missing"):
            assert "expected" in result
            assert all("expected" in d for d in result["differences"])
        else:
            assert "expected" not in result


@pytest.mark.usefixtures("expected_env")
def test_self_test_mode_shows_expected_values_for_every_case(suite: Suite, declarations_for: LoadDeclarations) -> None:
    report = run_suite(suite, declarations_for("2.0", TYPICAL_2_0), load_adapter("py:echo_adapter:adapt"))
    assert report["mode"] == "self-test"
    in_scope = [r for r in report["results"] if r["verdict"] != "out-of-scope"]
    assert in_scope
    assert all("expected" in r for r in in_scope)


@pytest.mark.usefixtures("expected_env")
def test_report_records_identity_counts_and_untested_options(
    suite: Suite, write_declarations: WriteDeclarations
) -> None:
    from ecooking_validation.declarations import load_declarations

    path = write_declarations("2.0", TYPICAL_2_0)
    report = run_suite(
        suite,
        load_declarations(path, suite),
        load_adapter("py:echo_adapter:adapt"),
        clock=lambda: "2026-12-14T10:00:00Z",
    )
    validate_report(report, suite)
    assert report["suite"]["release"] == (suite.root / "VERSION").read_text().strip()
    assert report["declarations"]["sha256"] == hashlib.sha256(path.read_bytes()).hexdigest()
    assert report["implementation"] == {"name": "runner-test", "version": "0.0.0", "build_hash": "test"}
    assert report["methodology"] == {"name": "MECD", "version": "2.0"}
    assert report["generated_at"] == "2026-12-14T10:00:00Z"
    by_status = report["counts"]["by_status"]
    assert sum(s["total"] for s in by_status.values()) == report["counts"]["total"]
    out_of_scope = [r["case_id"] for r in report["results"] if r["verdict"] == "out-of-scope"]
    assert out_of_scope == [c.case_id for c in suite.cases if "2.0" not in c.versions]
    assert "L2-05e" in out_of_scope
    assert report["counts"]["in_scope"] == report["counts"]["total"] - len(out_of_scope)
    assert report["scope"] == {"layers": [1, 2]}
    untested = {(n["declaration"], n["option"]): n["cases"] for n in report["not_tested"]}
    assert untested[("cap_scope", "each household (§14.1.4(b))")] == ["L2-05d"]
    assert untested[("gap_fill", "no replacement (missing days add nothing)")] == ["L1-02b", "L1-05b"]
    assert ("cap_in_method_2", "Eq. 13 as printed (cap computed but not used)") in untested


@pytest.mark.usefixtures("expected_env")
def test_undeclared_values_are_reported(suite: Suite, declarations_for: LoadDeclarations) -> None:
    report = run_suite(suite, declarations_for("2.1", {}), load_adapter("py:echo_adapter:adapt"))
    validate_report(report, suite)
    undeclared = {u["declaration"]: u["cases"] for u in report["undeclared"]}
    assert undeclared["ceiling_rule"] == ["L1-01a", "L1-01b"]
    assert "cap_in_method_2" not in undeclared  # settled for 2.1
    fixed = [
        r for r in report["results"] if r["status"] == "fixed" and not r["declared"] and r["verdict"] != "out-of-scope"
    ]
    assert fixed
    assert all(r["verdict"] == "passed" for r in fixed)
    assert exit_status(report) == 1


@pytest.mark.usefixtures("expected_env")
def test_other_methodology_puts_every_case_out_of_scope(suite: Suite, declarations_for: LoadDeclarations) -> None:
    report = run_suite(suite, declarations_for("2.0", {}, methodology="RECH"), load_adapter("py:echo_adapter:adapt"))
    validate_report(report, suite)
    assert len(report["results"]) == len(suite.cases)
    assert all(r["verdict"] == "out-of-scope" for r in report["results"])
    assert report["counts"]["in_scope"] == 0
    assert any("no case applies" in w for w in report["warnings"])
    assert exit_status(report) == 0


def echo_layer_crash_other(layer: int) -> Callable[[dict[str, Any]], dict[str, Any]]:
    """Echoes cases of one layer and raises on the other, like a component that handles one
    step only. Test use only."""

    def adapter(case: dict[str, Any]) -> dict[str, Any]:
        if case["layer"] != layer:
            raise RuntimeError(f"this component does not handle layer {case['layer']}")
        return adapt(case)

    return adapter


@pytest.mark.usefixtures("expected_env")
@pytest.mark.parametrize("layer", [1, 2])
def test_layer_scope_runs_one_layer_only(suite: Suite, declarations_for: LoadDeclarations, layer: int) -> None:
    adapter = PythonAdapter(f"layer{layer}", echo_layer_crash_other(layer))
    declarations = declarations_for("2.0", TYPICAL_2_0)
    report = run_suite(suite, declarations, adapter, layers=(layer,))
    validate_report(report, suite)
    assert report["scope"] == {"layers": [layer]}
    versions = {c.case_id: c.versions for c in suite.cases}
    for result in report["results"]:
        if result["layer"] != layer:
            assert result["verdict"] == "out-of-scope"
            if "2.0" in versions[result["case_id"]]:
                assert result["out_of_scope_because"] == f"layer {result['layer']}, outside the layers under test"
            assert "expected" not in result
        else:
            assert result["verdict"] in ("passed", "not-applicable", "out-of-scope")
    counts = report["counts"]["by_verdict"]
    assert counts["error"] == 0
    assert counts["passed"] > 0
    assert counts["out-of-scope"] >= sum(1 for c in suite.cases if c.vector.layer != layer)
    assert exit_status(report) == 0
    # The same component run against both layers fails on the layer it does not handle.
    both = run_suite(suite, declarations, adapter)
    assert both["counts"]["by_verdict"]["error"] > 0
    assert exit_status(both) == 1
