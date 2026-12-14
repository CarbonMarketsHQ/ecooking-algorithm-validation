"""The command line: export, declarations-template, run and report."""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

import jsonschema
import pytest

from ecooking_validation.cli import main
from ecooking_validation.suite import DECLARATIONS_SCHEMA, Suite

from conftest import REPO_ROOT, TESTS_DIR, TYPICAL_2_0, WriteDeclarations


def test_export_without_expected(suite: Suite, tmp_path: Path) -> None:
    out = tmp_path / "cases-only"
    assert main(["export", "--suite", str(REPO_ROOT), "--out", str(out)]) == 0
    assert not (out / "expected").exists()
    index = json.loads((out / "index.json").read_text())
    assert index["suite"]["release"] == suite.release
    assert index["with_expected"] is False
    assert index["case_count"] == len(suite.cases) == len(list((out / "cases").glob("*.json")))
    document = json.loads((out / "cases" / "L2-05c.json").read_text())
    assert document["vector_id"] == "L2-05"
    assert document["vector_version"] == "1.0.0"
    assert document["status"] == "declared"
    assert document["layer"] == 2
    assert document["methodology"] == "MECD"
    assert document["versions"] == ["2.0"]
    assert document["declared"]["cap_in_method_2"].startswith("Eq. 13")
    assert document["parameters"]["R_SC_stat"] == 8.0
    assert document["tolerance"]["absolute"] == 0.000001
    assert "expected" not in document
    assert "BE_t" in document["outputs"]


def test_export_with_expected(suite: Suite, tmp_path: Path) -> None:
    out = tmp_path / "with-expected"
    assert main(["export", "--suite", str(REPO_ROOT), "--out", str(out), "--with-expected"]) == 0
    expected = json.loads((out / "expected" / "L1-01a.json").read_text())
    assert expected["expected"]["energy_recorded_kwh"] == 4.05
    assert expected["detects"][0]["error"] == "All readings summed without a ceiling check"
    index = json.loads((out / "index.json").read_text())
    assert index["cases"][0]["expected_file"] == "expected/L1-01a.json"


def test_export_refuses_a_directory_in_use(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    (tmp_path / "old.json").write_text("{}")
    assert main(["export", "--suite", str(REPO_ROOT), "--out", str(tmp_path)]) == 2
    assert "not an empty directory" in capsys.readouterr().err


@pytest.mark.parametrize("version", ["2.0", "2.1"])
def test_declarations_template(suite: Suite, version: str, capsys: pytest.CaptureFixture[str]) -> None:
    assert main(["declarations-template", "--suite", str(REPO_ROOT), "--version", version]) == 0
    template = json.loads(capsys.readouterr().out)
    assert template["methodology"] == {"name": "MECD", "version": version}
    guide = template["guide"]
    assert set(guide) >= set(TYPICAL_2_0)
    assert guide["ceiling_rule"]["options"] == ["greater than the ceiling", "greater than or equal to the ceiling"]
    assert guide["cap_scope"]["meaning"]["L2-05"].startswith("The level at which")
    if version == "2.1":
        assert guide["cap_in_method_2"]["settled_for_version"] == "applies (§7.4.2.1)"
        assert "cap_in_method_2" not in template["declarations"]
    else:
        assert guide["cap_in_method_2"]["settled_for_version"] is None
        assert template["declarations"]["cap_in_method_2"] is None
    # Filled in with an implementation, the template is a valid declarations file.
    template["implementation"] = {"name": "x", "version": "1", "build_hash": "abc"}
    jsonschema.validate(template, suite.schema(DECLARATIONS_SCHEMA))


def test_declarations_template_unknown_version(capsys: pytest.CaptureFixture[str]) -> None:
    assert main(["declarations-template", "--suite", str(REPO_ROOT), "--version", "9.9"]) == 2
    assert "no vector covers version 9.9" in capsys.readouterr().err


def test_invalid_declarations_file(write_declarations: WriteDeclarations, tmp_path: Path) -> None:
    path = tmp_path / "bad.json"
    path.write_text(json.dumps({"methodology": {"name": "MECD", "version": "2.0"}}))
    status = main(["run", "--suite", str(REPO_ROOT), "--declarations", str(path), "--adapter", "py:echo_adapter:adapt"])
    assert status == 2


def test_run_and_report_through_the_module(write_declarations: WriteDeclarations, tmp_path: Path) -> None:
    export_dir = tmp_path / "export"
    assert main(["export", "--suite", str(REPO_ROOT), "--out", str(export_dir), "--with-expected"]) == 0
    declarations = write_declarations("2.1", TYPICAL_2_0)
    report_path = tmp_path / "report.json"
    adapter = f'cmd:"{sys.executable}" "{TESTS_DIR / "echo_adapter.py"}" "{export_dir}"'
    run = subprocess.run(
        [
            sys.executable,
            "-m",
            "ecooking_validation",
            "run",
            "--declarations",
            str(declarations),
            "--adapter",
            adapter,
            "--mode",
            "witnessed",
            "--out",
            str(report_path),
        ],
        cwd=REPO_ROOT,
        env={
            **os.environ,
            "PYTHONPATH": os.pathsep.join([str(REPO_ROOT / "runner"), os.environ.get("PYTHONPATH", "")]),
        },
        capture_output=True,
        text=True,
        check=False,
    )
    assert run.returncode == 0, run.stderr
    assert "cases in scope" in run.stderr
    report = json.loads(report_path.read_text())
    assert report["mode"] == "witnessed"
    assert report["counts"]["by_verdict"]["failed"] == 0
    md_path = tmp_path / "report.md"
    status = main(
        ["report", str(report_path), "--suite", str(REPO_ROOT), "--format", "md", "--validate", "--out", str(md_path)]
    )
    assert status == 0
    assert "| Mode | witnessed |" in md_path.read_text()


def test_report_rejects_a_file_that_is_not_a_report(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    path = tmp_path / "not-a-report.json"
    path.write_text(json.dumps({"results": []}))
    assert main(["report", str(path)]) == 2
    assert "is not a conformance report" in capsys.readouterr().err


def test_run_one_layer(write_declarations: WriteDeclarations, export_dir: Path, tmp_path: Path) -> None:
    declarations = write_declarations("2.0", TYPICAL_2_0)
    report_path = tmp_path / "layer-2.json"
    adapter = f'cmd:"{sys.executable}" "{TESTS_DIR / "echo_adapter.py"}" "{export_dir}"'
    args = ["run", "--suite", str(REPO_ROOT), "--declarations", str(declarations), "--adapter", adapter]
    assert main([*args, "--layer", "2", "--out", str(report_path)]) == 0
    report = json.loads(report_path.read_text())
    assert report["scope"] == {"layers": [2]}
    assert {r["verdict"] for r in report["results"] if r["layer"] == 1} == {"out-of-scope"}
    with pytest.raises(SystemExit):
        main([*args, "--layer", "3"])
