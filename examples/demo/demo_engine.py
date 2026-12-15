"""A stand-in engine for the demo run. It is not a calculation engine and computes nothing.

It answers each case from the expected outputs written by
``python -m ecooking_validation export --with-expected``, and on one case (L1-01a) it makes a
common mistake on purpose: it adds up every hourly reading without checking the stove's
ceiling. The run therefore shows each kind of verdict, including a failure that the report
names. A report produced with this engine says nothing about any real software.

Usage, as a command adapter: python examples/demo/demo_engine.py <export folder>
It reads one case on standard input and prints its outputs on standard output.
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

MISTAKE = "All readings summed without a ceiling check"


def answer(case: dict, export_dir: Path) -> dict:
    record = json.loads((export_dir / "expected" / f"{case['case_id']}.json").read_text(encoding="utf-8"))
    outputs = dict(record["expected"])
    for detect in record.get("detects", []):
        if detect["error"] == MISTAKE:
            outputs.update(detect["output"])
    return outputs


if __name__ == "__main__":
    print(json.dumps(answer(json.load(sys.stdin), Path(sys.argv[1]))))
