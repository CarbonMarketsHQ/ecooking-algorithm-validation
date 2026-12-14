"""Run the suite against an implementation and build the conformance report."""

from __future__ import annotations

import json
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal

import jsonschema

from ecooking_validation import RUNNER_NAME, __version__
from ecooking_validation.adapters import Adapter, AdapterError
from ecooking_validation.compare import compare, json_safe, known_errors, verdict_for
from ecooking_validation.declarations import DeclarationsFile, declaration_warnings
from ecooking_validation.selection import Scope, select
from ecooking_validation.suite import REPORT_SCHEMA, Case, JSONObject, Suite

Mode = Literal["self-test", "witnessed"]

VERDICTS = ("passed", "failed", "missing", "error", "not-applicable", "undeclared", "out-of-scope")
LAYERS = (1, 2)
STATUSES = ("fixed", "declared", "proposal")
FAILING = ("failed", "missing")
REPORT_FORMAT = "1.0"


class ReportError(Exception):
    """The report does not match its schema."""


def _shows_expected(mode: Mode, verdict: str) -> bool:
    # Out-of-scope cases are not part of the run. Otherwise witnessed mode follows NIST ACVP:
    # expected values are disclosed only for failing cases.
    if verdict == "out-of-scope":
        return False
    return mode == "self-test" or verdict in FAILING


def run_case(case: Case, scope: Scope, declared: JSONObject, adapter: Adapter, mode: Mode) -> JSONObject:
    """The result of one case. The adapter is called only when the case is applicable."""
    selection = select(case, scope, declared)
    result: JSONObject = {
        "case_id": case.case_id,
        "vector_id": case.vector.vector_id,
        "vector_version": case.vector.version,
        "layer": case.vector.layer,
        "status": case.status,
        "declared": case.declared,
    }
    if selection.applicability == "out-of-scope":
        result["verdict"] = "out-of-scope"
        result["out_of_scope_because"] = selection.out_of_scope_because
    elif selection.applicability == "not-applicable":
        result["verdict"] = "not-applicable"
        result["not_applicable_because"] = [m.as_json() for m in selection.mismatches]
        if selection.undeclared:
            result["undeclared"] = selection.undeclared
    elif selection.applicability == "undeclared":
        result["verdict"] = "undeclared"
        result["undeclared"] = selection.undeclared
    else:
        try:
            output = adapter(case.document())
        except AdapterError as err:
            result["verdict"] = "error"
            result["error"] = str(err)
        else:
            differences = compare(case.expected, output, case.vector.tolerance_absolute)
            verdict = verdict_for(differences)
            result["verdict"] = verdict
            result["output"] = json_safe(output)
            if differences:
                show = _shows_expected(mode, verdict)
                result["differences"] = [d.as_json(show) for d in differences]
                named = known_errors(case, output)
                if named:
                    result["known_errors"] = named
    if _shows_expected(mode, result["verdict"]):
        result["expected"] = json_safe(case.expected)
    return result


def _counts(results: list[JSONObject]) -> JSONObject:
    by_verdict = dict.fromkeys(VERDICTS, 0)
    by_status: dict[str, dict[str, int]] = {s: {"total": 0, **dict.fromkeys(VERDICTS, 0)} for s in STATUSES}
    for result in results:
        by_verdict[result["verdict"]] += 1
        by_status[result["status"]]["total"] += 1
        by_status[result["status"]][result["verdict"]] += 1
    in_scope = len(results) - by_verdict["out-of-scope"]
    return {"total": len(results), "in_scope": in_scope, "by_verdict": by_verdict, "by_status": by_status}


def _not_tested(results: list[JSONObject]) -> list[JSONObject]:
    """Declaration values that some cases assume but these declarations rule out."""
    groups: list[JSONObject] = []
    for result in results:
        if result["verdict"] != "not-applicable":
            continue
        for mismatch in result["not_applicable_because"]:
            for group in groups:
                if group["declaration"] == mismatch["declaration"] and group["option"] == mismatch["case_value"]:
                    group["cases"].append(result["case_id"])
                    break
            else:
                groups.append(
                    {
                        "declaration": mismatch["declaration"],
                        "option": mismatch["case_value"],
                        "value_in_force": mismatch["value_in_force"],
                        "source": mismatch["source"],
                        "cases": [result["case_id"]],
                    }
                )
    return sorted(groups, key=lambda g: (g["declaration"], json.dumps(g["option"], ensure_ascii=False)))


def _undeclared(results: list[JSONObject]) -> list[JSONObject]:
    """Declarations that in-scope cases need and the developer did not give."""
    needed: dict[str, list[str]] = {}
    for result in results:
        for name in result.get("undeclared", []):
            needed.setdefault(name, []).append(result["case_id"])
    return [{"declaration": name, "cases": cases} for name, cases in sorted(needed.items())]


def _now() -> str:
    return datetime.now(UTC).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def run_suite(
    suite: Suite,
    declarations: DeclarationsFile,
    adapter: Adapter,
    mode: Mode = "self-test",
    layers: tuple[int, ...] = LAYERS,
    clock: Callable[[], str] = _now,
) -> JSONObject:
    """Run every in-scope case and return the conformance report.

    ``layers`` limits the run to layer 1 (raw telemetry to device energy), layer 2 (device
    energy to emission reductions) or both, for systems that split the two steps between
    components. Cases of other layers are out of scope and do not count as failures.
    """
    generated_at = clock()
    version = declarations.methodology_version
    scope = Scope(declarations.methodology_name, version, tuple(sorted(set(layers))))
    warnings = declaration_warnings(suite, declarations)
    results = [run_case(case, scope, declarations.values, adapter, mode) for case in suite.cases]
    if all(r["verdict"] == "out-of-scope" for r in results):
        layer_text = " and ".join(str(n) for n in scope.layers)
        warnings.append(
            f"no case applies to methodology {declarations.methodology_name} version {version} in layer {layer_text}"
        )
    return {
        "report_format": REPORT_FORMAT,
        "suite": suite.info().as_json(),
        "runner": {"name": RUNNER_NAME, "version": __version__},
        "implementation": {
            "name": declarations.implementation["name"],
            "version": declarations.implementation["version"],
            "build_hash": declarations.implementation["build_hash"],
        },
        "methodology": {"name": declarations.methodology_name, "version": version},
        "scope": {"layers": list(scope.layers)},
        "declarations": {
            "file": declarations.path.name,
            "sha256": declarations.sha256,
            "values": declarations.values,
        },
        "adapter": adapter.spec,
        "mode": mode,
        "generated_at": generated_at,
        "counts": _counts(results),
        "results": results,
        "undeclared": _undeclared(results),
        "not_tested": _not_tested(results),
        "warnings": warnings,
    }


def validate_report(report: JSONObject, suite: Suite) -> None:
    """Check the report against ``schema/conformance-report.schema.json``."""
    schema = suite.schema(REPORT_SCHEMA)
    try:
        jsonschema.validate(report, schema)
    except jsonschema.ValidationError as err:
        location = "/".join(str(p) for p in err.absolute_path) or "the top level"
        raise ReportError(f"report does not match {REPORT_SCHEMA} at {location}: {err.message}") from err


def dump_report(report: JSONObject) -> str:
    """The report as strict JSON."""
    return json.dumps(report, indent=2, ensure_ascii=False, allow_nan=False) + "\n"


def write_report(report: JSONObject, suite: Suite, path: Path | None) -> str:
    """Validate the report, then write it to ``path`` if given. Returns the JSON text."""
    validate_report(report, suite)
    text = dump_report(report)
    if path is not None:
        path.write_text(text, encoding="utf-8")
    return text


def exit_status(report: JSONObject) -> int:
    """0 when every applicable case passed and nothing was left undeclared, otherwise 1.

    Cases that are not applicable or out of scope do not affect the status."""
    counts: dict[str, Any] = report["counts"]["by_verdict"]
    return 1 if any(counts[v] for v in ("failed", "missing", "error", "undeclared")) else 0
