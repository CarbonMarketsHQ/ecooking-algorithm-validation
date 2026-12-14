"""Write the cases as JSON files, one per case, with expected outputs kept apart."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from ecooking_validation import __version__
from ecooking_validation.suite import JSONObject, Suite


class ExportError(Exception):
    """The output directory cannot be used."""


def _write(path: Path, data: Any) -> None:
    path.write_text(json.dumps(data, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def export(suite: Suite, out: Path, with_expected: bool = False) -> JSONObject:
    """Write ``cases/<case-id>.json``, optionally ``expected/<case-id>.json``, and ``index.json``.

    The directory must be new or empty, so that expected outputs from an earlier export
    cannot sit beside cases exported without them.
    """
    if out.exists() and (not out.is_dir() or any(out.iterdir())):
        raise ExportError(f"{out} exists and is not an empty directory")
    (out / "cases").mkdir(parents=True)
    if with_expected:
        (out / "expected").mkdir()
    entries: list[JSONObject] = []
    for case in suite.cases:
        _write(out / "cases" / f"{case.case_id}.json", case.document())
        entry: JSONObject = {
            "case_id": case.case_id,
            "vector_id": case.vector.vector_id,
            "vector_version": case.vector.version,
            "status": case.status,
            "versions": list(case.versions),
            "file": f"cases/{case.case_id}.json",
        }
        if with_expected:
            _write(out / "expected" / f"{case.case_id}.json", case.expected_document())
            entry["expected_file"] = f"expected/{case.case_id}.json"
        entries.append(entry)
    info = suite.info()
    index: JSONObject = {
        "suite": {"release": info.release, "commit": info.commit, "vectors_sha256": info.vectors_sha256},
        "runner_version": __version__,
        "with_expected": with_expected,
        "case_count": len(entries),
        "cases": entries,
    }
    _write(out / "index.json", index)
    return index
