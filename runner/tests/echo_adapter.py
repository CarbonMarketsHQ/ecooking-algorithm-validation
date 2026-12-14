"""TEST-ONLY ADAPTER. It exists only to test the runner and is never an implementation.

It computes nothing. It looks up the case's expected outputs in a directory written by
``python -m ecooking_validation export --with-expected`` and echoes them back, so every
applicable case passes by construction. A report produced with it says nothing about any
software and must never be presented as evidence of conformance.

Two ways in, matching the two adapter forms the runner accepts:

- ``py:echo_adapter:adapt`` reads the directory from the ``EAV_TEST_EXPECTED_DIR``
  environment variable;
- ``cmd:python echo_adapter.py DIR`` reads one case document on standard input and prints
  the expected outputs on standard output.
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path
from typing import Any

EXPECTED_DIR_ENV = "EAV_TEST_EXPECTED_DIR"


def expected_for(case_id: str, expected_dir: Path) -> dict[str, Any]:
    """The expected outputs of one case, read from ``expected/<case-id>.json``."""
    document = json.loads((expected_dir / "expected" / f"{case_id}.json").read_text(encoding="utf-8"))
    expected: dict[str, Any] = document["expected"]
    return expected


def detects_for(case_id: str, expected_dir: Path) -> list[dict[str, Any]]:
    """The known wrong outputs of one case, read from the same file."""
    document = json.loads((expected_dir / "expected" / f"{case_id}.json").read_text(encoding="utf-8"))
    detects: list[dict[str, Any]] = document["detects"]
    return detects


def adapt(case: dict[str, Any]) -> dict[str, Any]:
    """Echo the expected outputs. Test use only."""
    return expected_for(case["case_id"], Path(os.environ[EXPECTED_DIR_ENV]))


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        print("usage: echo_adapter.py EXPORT_DIR < case.json", file=sys.stderr)
        return 2
    case = json.load(sys.stdin)
    json.dump(expected_for(case["case_id"], Path(argv[1])), sys.stdout)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
