"""Decide which cases apply to an implementation, from its methodology version and declarations.

A case is in scope when the declared methodology version is among the versions the case
applies to. An in-scope case is:

- applicable when every declaration the case assumes equals the developer's declared value,
  or the value the vector settles for that version where it settles one;
- not-applicable when any of those values differs;
- undeclared when it assumes a declaration the developer did not give and the vector does
  not settle, and no other declaration differs.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Literal

from ecooking_validation.suite import Case, JSONObject

Applicability = Literal["out-of-scope", "applicable", "not-applicable", "undeclared"]


@dataclass(frozen=True)
class Mismatch:
    """A declaration whose value in the case differs from the value in force."""

    name: str
    case_value: Any
    value_in_force: Any
    source: Literal["developer", "settled"]

    def as_json(self) -> JSONObject:
        return {
            "declaration": self.name,
            "case_value": self.case_value,
            "value_in_force": self.value_in_force,
            "source": self.source,
        }


@dataclass(frozen=True)
class Selection:
    """Why a case does or does not run."""

    applicability: Applicability
    mismatches: list[Mismatch] = field(default_factory=list)
    undeclared: list[str] = field(default_factory=list)


def values_equal(a: Any, b: Any) -> bool:
    """Declaration values match when they are the same string, boolean or number."""
    if isinstance(a, bool) or isinstance(b, bool):
        return isinstance(a, bool) and isinstance(b, bool) and a == b
    if isinstance(a, int | float) and isinstance(b, int | float):
        return a == b
    return type(a) is type(b) and bool(a == b)


def select(case: Case, version: str, declared: JSONObject) -> Selection:
    """Classify one case for a methodology version and a set of declared values.

    A declared value of ``None`` counts as not declared.
    """
    if version not in case.versions:
        return Selection("out-of-scope")
    mismatches: list[Mismatch] = []
    undeclared: list[str] = []
    for name, case_value in case.declared.items():
        settled = case.settled_value(name, version)
        if settled is not None:
            if not values_equal(case_value, settled):
                mismatches.append(Mismatch(name, case_value, settled, "settled"))
        elif declared.get(name) is not None:
            if not values_equal(case_value, declared[name]):
                mismatches.append(Mismatch(name, case_value, declared[name], "developer"))
        else:
            undeclared.append(name)
    if mismatches:
        return Selection("not-applicable", mismatches, undeclared)
    if undeclared:
        return Selection("undeclared", [], undeclared)
    return Selection("applicable")
