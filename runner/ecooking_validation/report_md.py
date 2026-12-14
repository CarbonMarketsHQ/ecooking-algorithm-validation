"""Render a conformance report as Markdown."""

from __future__ import annotations

import json
from typing import Any

from ecooking_validation.run import STATUSES, VERDICTS
from ecooking_validation.suite import JSONObject


def _cell(value: Any) -> str:
    text = value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)
    return text.replace("|", "\\|").replace("\n", " ")


def _table(header: list[str], rows: list[list[Any]]) -> list[str]:
    lines = ["| " + " | ".join(header) + " |", "|" + "|".join("---" for _ in header) + "|"]
    lines.extend("| " + " | ".join(_cell(c) for c in row) + " |" for row in rows)
    return lines


def _suite_line(suite: JSONObject) -> str:
    text = f"release {suite['release']}"
    if suite.get("commit"):
        text += f", commit {suite['commit'][:12]}"
    if suite.get("vectors_modified"):
        text += ", with uncommitted changes to the vectors"
    return text


def _note(result: JSONObject) -> str:
    verdict = result["verdict"]
    if verdict == "not-applicable":
        return "; ".join(
            f"{m['declaration']}: case assumes {_cell(m['case_value'])}" for m in result["not_applicable_because"]
        )
    if verdict == "undeclared":
        return "needs " + ", ".join(result["undeclared"])
    if verdict == "error":
        return str(result["error"])
    if verdict == "out-of-scope":
        return str(result["out_of_scope_because"])
    if verdict in ("failed", "missing"):
        keys = ", ".join(d["path"] for d in result["differences"])
        known = result.get("known_errors")
        return f"{keys} (known error: {'; '.join(known)})" if known else keys
    return ""


_LAYER_NAMES = {1: "1 (raw telemetry to device energy)", 2: "2 (device energy to emission reductions)"}


def _layers_line(report: JSONObject) -> str:
    return " and ".join(_LAYER_NAMES.get(n, str(n)) for n in report["scope"]["layers"])


def _out_of_scope_line(report: JSONObject) -> str:
    n = report["counts"]["by_verdict"]["out-of-scope"]
    if n == 0:
        return "Every case in the suite is in scope."
    verb = "case is" if n == 1 else "cases are"
    return f"{n} {verb} out of scope for this methodology version or layer."


def render(report: JSONObject) -> str:
    """A readable summary of the report, with every case listed."""
    impl = report["implementation"]
    meth = report["methodology"]
    counts = report["counts"]
    lines = [
        f"# Conformance report: {impl['name']} {impl['version']}",
        "",
        *_table(
            ["Item", "Value"],
            [
                ["Implementation", f"{impl['name']} {impl['version']}, build {impl['build_hash']}"],
                ["Methodology", f"{meth['name']} {meth['version']}"],
                ["Layers under test", _layers_line(report)],
                ["Mode", report["mode"]],
                ["Run at (UTC)", report["generated_at"]],
                ["Suite", _suite_line(report["suite"])],
                ["Vectors SHA-256", report["suite"]["vectors_sha256"]],
                ["Runner", f"{report['runner']['name']} {report['runner']['version']}"],
                ["Declarations file", f"{report['declarations']['file']}, SHA-256 {report['declarations']['sha256']}"],
                ["Adapter", report["adapter"]],
            ],
        ),
        "",
        "## Summary",
        "",
        f"{counts['by_verdict']['passed']} of {counts['in_scope']} cases in scope passed. {_out_of_scope_line(report)}",
        "",
        *_table(["Verdict", "Cases"], [[v, counts["by_verdict"][v]] for v in VERDICTS]),
        "",
        "By case status:",
        "",
        *_table(
            ["Status", "Total", *VERDICTS],
            [[s, counts["by_status"][s]["total"], *(counts["by_status"][s][v] for v in VERDICTS)] for s in STATUSES],
        ),
        "",
    ]
    failing = [r for r in report["results"] if r["verdict"] in ("failed", "missing", "error")]
    if failing:
        lines += ["## Cases that did not pass", ""]
        for result in failing:
            lines += [
                f"### {result['case_id']} ({result['vector_id']} v{result['vector_version']}): {result['verdict']}",
                "",
            ]
            if result["verdict"] == "error":
                lines += [f"The adapter failed: {_cell(result['error'])}", ""]
                continue
            for name in result.get("known_errors", []):
                lines += [f"Matches the known error: {name}", ""]
            rows = [
                [d["path"], d["kind"], d.get("expected", "(hidden)"), d.get("got", "(absent)")]
                for d in result["differences"]
            ]
            lines += [*_table(["Output", "Difference", "Expected", "Got"], rows), ""]
    if report["undeclared"]:
        lines += ["## Declarations needed but not given", ""]
        lines += _table(
            ["Declaration", "Cases"], [[u["declaration"], ", ".join(u["cases"])] for u in report["undeclared"]]
        )
        lines += [""]
    if report["not_tested"]:
        lines += [
            "## Declaration options not tested",
            "",
            "These cases assume a value other than the one in force, so they did not run.",
            "",
        ]
        lines += _table(
            ["Declaration", "Option not tested", "Value in force", "Cases"],
            [
                [n["declaration"], n["option"], f"{_cell(n['value_in_force'])} ({n['source']})", ", ".join(n["cases"])]
                for n in report["not_tested"]
            ],
        )
        lines += [""]
    if report["warnings"]:
        lines += ["## Warnings", ""]
        lines += [f"- {w}" for w in report["warnings"]]
        lines += [""]
    lines += ["## All cases", ""]
    lines += _table(
        ["Case", "Vector", "Layer", "Status", "Verdict", "Note"],
        [
            [r["case_id"], f"{r['vector_id']} v{r['vector_version']}", r["layer"], r["status"], r["verdict"], _note(r)]
            for r in report["results"]
        ],
    )
    return "\n".join(lines) + "\n"
