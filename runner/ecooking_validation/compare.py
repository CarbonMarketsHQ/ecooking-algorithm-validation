"""Compare an implementation's outputs with a case's expected outputs.

Rules, applied key by key over the expected outputs:

- a number written with a decimal point in the vector is compared within the vector's
  absolute tolerance, inclusive;
- a whole number (a count, an hour, a number of credits) must match exactly;
- booleans, strings and nulls must match exactly;
- lists must have the same length and are compared item by item, in order;
- objects are compared over the expected keys only. Keys the implementation adds are
  ignored, at every level.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any, Literal

from ecooking_validation.suite import Case, JSONObject

DifferenceKind = Literal["missing", "value", "type", "length"]

# Allowance for binary floating point at the tolerance boundary, so that 4.0505 is within
# 0.0005 of 4.05 although 4.0505 - 4.05 is 0.00050000000000039 in binary.
_EPSILON = 1e-12


@dataclass(frozen=True)
class Difference:
    """One place where the output does not match."""

    path: str
    kind: DifferenceKind
    expected: Any
    got: Any = None

    def as_json(self, show_expected: bool) -> JSONObject:
        item: JSONObject = {"path": self.path, "kind": self.kind}
        if show_expected:
            item["expected"] = json_safe(self.expected)
        if self.kind != "missing":
            item["got"] = json_safe(self.got)
        return item


def _is_number(value: Any) -> bool:
    return isinstance(value, int | float) and not isinstance(value, bool)


def _join(path: str, key: str) -> str:
    return f"{path}.{key}" if path else key


def compare(expected: Any, got: Any, tolerance: float, path: str = "") -> list[Difference]:
    """Every difference between ``got`` and ``expected``, under the rules above."""
    if isinstance(expected, bool) or expected is None or isinstance(expected, str):
        same = type(got) is type(expected) and got == expected
        return [] if same else [Difference(path, "value", expected, got)]
    if isinstance(expected, int):
        if not _is_number(got):
            return [Difference(path, "type", expected, got)]
        return [] if got == expected else [Difference(path, "value", expected, got)]
    if isinstance(expected, float):
        if not _is_number(got):
            return [Difference(path, "type", expected, got)]
        within = math.isfinite(got) and abs(got - expected) <= tolerance + _EPSILON
        return [] if within else [Difference(path, "value", expected, got)]
    if isinstance(expected, list):
        if not isinstance(got, list):
            return [Difference(path, "type", expected, got)]
        if len(got) != len(expected):
            return [Difference(path, "length", expected, got)]
        found: list[Difference] = []
        for index, (e, g) in enumerate(zip(expected, got, strict=True)):
            found.extend(compare(e, g, tolerance, f"{path}[{index}]"))
        return found
    if isinstance(expected, dict):
        if not isinstance(got, dict):
            return [Difference(path, "type", expected, got)]
        found = []
        for key, value in expected.items():
            where = _join(path, str(key))
            if key not in got:
                found.append(Difference(where, "missing", value))
            else:
                found.extend(compare(value, got[key], tolerance, where))
        return found
    raise TypeError(f"cannot compare an expected value of type {type(expected).__name__} at {path}")


def verdict_for(differences: list[Difference]) -> Literal["passed", "failed", "missing"]:
    """``missing`` when the only differences are absent keys, ``failed`` when any value differs."""
    if not differences:
        return "passed"
    if all(d.kind == "missing" for d in differences):
        return "missing"
    return "failed"


def known_errors(case: Case, got: JSONObject) -> list[str]:
    """The ``detects`` entries whose outputs all appear, matching, in what was returned."""
    tolerance = case.vector.tolerance_absolute
    return [d.error for d in case.detects if not compare(d.output, got, tolerance)]


def json_safe(value: Any) -> Any:
    """Replace non-finite numbers, which JSON cannot hold, with their names as strings."""
    if isinstance(value, float) and not math.isfinite(value):
        return "NaN" if math.isnan(value) else ("Infinity" if value > 0 else "-Infinity")
    if isinstance(value, list):
        return [json_safe(v) for v in value]
    if isinstance(value, dict):
        return {str(k): json_safe(v) for k, v in value.items()}
    return value
