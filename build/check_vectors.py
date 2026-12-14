"""Check the test vectors without implementing the methodology.

Two checks run on every file in vectors/:

1. The file validates against schema/vector.schema.json, its id matches its file name,
   case ids carry the vector id, and every source key exists in sources/sources.yaml.
2. Every working line of the form "name = expression = value" is re-evaluated. The
   expression may use digits, + − × ÷, parentheses, MIN and floor. This catches slips in
   the hand arithmetic. It does not compute any expected output: the expression is the
   author's, copied from the methodology by hand.

Run: python3 build/check_vectors.py   (from the package root)
"""

import json
import math
import re
import sys
from pathlib import Path

import jsonschema
import yaml

ROOT = Path(__file__).resolve().parent.parent
LINE = re.compile(r"^\s*(?:Fleet check:\s*)?([A-Za-z_][\w]*)\s*=\s*(.+?)\s*=\s*(-?[0-9][0-9.]*)")
SAFE = re.compile(r"^[0-9.\s+\-*/(),]*$")


def evaluate(expr):
    e = (expr.replace("×", "*").replace("÷", "/").replace("−", "-")
             .replace("MIN", "min").replace("floor", "math.floor"))
    bare = e.replace("min", "").replace("math.floor", "")
    if not SAFE.match(bare):
        return None
    return eval(e, {"__builtins__": {}, "min": min, "math": math})


def decimals(text):
    return len(text.split(".")[1]) if "." in text else 0


def main():
    schema = json.loads((ROOT / "schema" / "vector.schema.json").read_text())
    sources = yaml.safe_load((ROOT / "sources" / "sources.yaml").read_text())
    problems, lines_checked, cases = [], 0, 0
    files = sorted((ROOT / "vectors").glob("*.yaml"))
    for path in files:
        v = yaml.safe_load(path.read_text())
        try:
            jsonschema.validate(v, schema)
        except jsonschema.ValidationError as err:
            problems.append(f"{path.name}: schema: {err.message} at {list(err.absolute_path)}")
            continue
        if not path.name.startswith(v["id"]):
            problems.append(f"{path.name}: id {v['id']} does not match the file name")
        for s in v["sources"]:
            if s["id"] not in sources:
                problems.append(f"{v['id']}: unknown source {s['id']}")
        for c in v["cases"]:
            cases += 1
            if not c["id"].startswith(v["id"]):
                problems.append(f"{c['id']}: case id does not carry vector id {v['id']}")
            worked = {}
            for line in c["working"]:
                m = LINE.match(line)
                if not m:
                    continue
                name, expr, stated = m.groups()
                stated = stated.rstrip(".")
                worked[name] = float(stated)
                got = evaluate(expr)
                if got is None:
                    continue
                lines_checked += 1
                allowed = max(1e-9, 0.5 * 10 ** -decimals(stated))
                if abs(got - float(stated)) > allowed:
                    problems.append(f"{c['id']}: {name} = {expr} gives {got!r}, working states {stated}")
            # An expected value that the working also derives must agree with it.
            for key, value in c["expected"].items():
                if isinstance(value, (int, float)) and not isinstance(value, bool) and key in worked:
                    if abs(worked[key] - value) > v["tolerance"]["absolute"]:
                        problems.append(f"{c['id']}: expected {key} = {value}, working gives {worked[key]}")
    print(f"{len(files)} vectors, {cases} cases, {lines_checked} arithmetic lines re-evaluated")
    for p in problems:
        print("PROBLEM", p)
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
