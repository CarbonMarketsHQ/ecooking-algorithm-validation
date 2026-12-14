"""Decide which cases apply to an implementation.

A case is in scope when its methodology and version match the declarations file and its
vector's layer is among the layers under test. An in-scope case is:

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
class Scope:
    """What the run covers: one methodology version, and one or both layers."""

    methodology: str
    version: str
    layers: tuple[int, ...] = (1, 2)

    def excludes(self, case: Case) -> str | None:
        """Why the case is out of scope, or ``None`` when it is in scope."""
        vector = case.vector
        if vector.methodology != self.methodology:
            return f"methodology {vector.methodology}, not {self.methodology}"
        if self.version not in case.versions:
            return f"applies to version {', '.join(case.versions)} only"
        if vector.layer not in self.layers:
            return f"layer {vector.layer}, outside the layers under test"
        return None


@dataclass(frozen=True)
class Selection:
    """Why a case does or does not run."""

    applicability: Applicability
    mismatches: list[Mismatch] = field(default_factory=list)
    undeclared: list[str] = field(default_factory=list)
    out_of_scope_because: str | None = None


def values_equal(a: Any, b: Any) -> bool:
    """Declaration values match when they are the same string, boolean or number."""
    if isinstance(a, bool) or isinstance(b, bool):
        return isinstance(a, bool) and isinstance(b, bool) and a == b
    if isinstance(a, int | float) and isinstance(b, int | float):
        return a == b
    return type(a) is type(b) and bool(a == b)


def select(case: Case, scope: Scope, declared: JSONObject) -> Selection:
    """Classify one case for a scope and a set of declared values.

    A declared value of ``None`` counts as not declared.
    """
    reason = scope.excludes(case)
    if reason is not None:
        return Selection("out-of-scope", out_of_scope_because=reason)
    version = scope.version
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
