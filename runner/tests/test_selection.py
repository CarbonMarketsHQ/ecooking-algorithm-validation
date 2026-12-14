"""Case selection: scope, applicability, undeclared values and settled declarations."""

from __future__ import annotations

from typing import Any

import pytest

from ecooking_validation.declarations import declaration_warnings
from ecooking_validation.selection import Scope, select, values_equal
from ecooking_validation.suite import Case, Suite

from conftest import TYPICAL_2_0, LoadDeclarations

FLEET = "fleet, users = operational devices × household size"
HOUSEHOLD = "each household (§14.1.4(b))"
CAP_APPLIES = "applies (§7.4.2.1)"
CAP_AS_PRINTED = "Eq. 13 as printed (cap computed but not used)"
V20 = Scope("MECD", "2.0")
V21 = Scope("MECD", "2.1")


def case(suite: Suite, case_id: str) -> Case:
    return next(c for c in suite.cases if c.case_id == case_id)


def test_applies_to_limits_scope(suite: Suite) -> None:
    assert select(case(suite, "L2-05c"), V21, TYPICAL_2_0).applicability == "out-of-scope"
    assert select(case(suite, "L2-05e"), V20, TYPICAL_2_0).applicability == "out-of-scope"
    assert select(case(suite, "L2-05e"), V21, TYPICAL_2_0).applicability == "applicable"


def test_layer_limits_scope(suite: Suite) -> None:
    layer_1 = Scope("MECD", "2.0", (1,))
    layer_2 = Scope("MECD", "2.0", (2,))
    l1, l2 = case(suite, "L1-01a"), case(suite, "L2-01a")
    assert select(l1, layer_1, TYPICAL_2_0).applicability == "applicable"
    assert select(l2, layer_1, {}).applicability == "out-of-scope"
    assert select(l2, layer_1, {}).out_of_scope_because == "layer 2, outside the layers under test"
    assert select(l1, layer_2, TYPICAL_2_0).applicability == "out-of-scope"
    assert select(l2, layer_2, {}).applicability == "applicable"


def test_other_methodology_is_out_of_scope(suite: Suite) -> None:
    selection = select(case(suite, "L1-01a"), Scope("RECH", "5.0"), TYPICAL_2_0)
    assert selection.applicability == "out-of-scope"
    assert selection.out_of_scope_because == "methodology MECD, not RECH"


def test_case_without_applies_to_covers_every_vector_version(suite: Suite) -> None:
    l1 = case(suite, "L1-01a")
    assert l1.applies_to is None
    assert l1.versions == ("2.0", "2.1")


def test_declared_value_that_differs_makes_case_not_applicable(suite: Suite) -> None:
    selection = select(case(suite, "L2-05d"), V20, TYPICAL_2_0)
    assert selection.applicability == "not-applicable"
    [mismatch] = selection.mismatches
    assert mismatch.name == "cap_scope"
    assert mismatch.case_value == HOUSEHOLD
    assert mismatch.value_in_force == FLEET
    assert mismatch.source == "developer"


def test_missing_declaration_is_undeclared(suite: Suite) -> None:
    selection = select(case(suite, "L1-01a"), V20, {})
    assert selection.applicability == "undeclared"
    assert selection.undeclared == ["hourly_ceiling_wh", "ceiling_rule"]


def test_null_declaration_counts_as_not_declared(suite: Suite) -> None:
    values = {**TYPICAL_2_0, "ceiling_rule": None}
    selection = select(case(suite, "L1-01a"), V20, values)
    assert selection.applicability == "undeclared"
    assert selection.undeclared == ["ceiling_rule"]


def test_not_applicable_takes_precedence_over_undeclared(suite: Suite) -> None:
    values = {"cap_scope": FLEET}
    selection = select(case(suite, "L2-05d"), V20, values)
    assert selection.applicability == "not-applicable"
    assert selection.undeclared == ["cap_in_method_2"]


def test_case_without_declarations_is_applicable(suite: Suite) -> None:
    assert select(case(suite, "L2-01a"), V20, {}).applicability == "applicable"


def test_settled_declaration_needs_no_value_in_2_1(suite: Suite) -> None:
    values = {"cap_scope": FLEET}
    assert select(case(suite, "L2-05a"), V21, values).applicability == "applicable"
    assert select(case(suite, "L2-07a"), V21, {"annual_scaling": "scaled by D ÷ 365"}).applicability == "applicable"
    in_2_0 = select(case(suite, "L2-05a"), V20, values)
    assert in_2_0.applicability == "undeclared"
    assert in_2_0.undeclared == ["cap_in_method_2"]


def test_settled_value_overrides_a_different_developer_value(suite: Suite, declarations_for: LoadDeclarations) -> None:
    values = {"cap_scope": FLEET, "cap_in_method_2": CAP_AS_PRINTED}
    assert select(case(suite, "L2-05a"), V21, values).applicability == "applicable"
    warnings = declaration_warnings(suite, declarations_for("2.1", values))
    assert any("cap_in_method_2 is settled for version 2.1" in w for w in warnings)


def test_case_value_that_differs_from_settled_value_is_not_applicable(suite: Suite) -> None:
    # L2-05c is limited to 2.0 by applies_to. Without that limit, the settled value for 2.1
    # would rule it out on its own. Check the settled path directly with a copy.
    original = case(suite, "L2-05c")
    widened = Case(
        vector=original.vector,
        case_id=original.case_id,
        status=original.status,
        description=original.description,
        applies_to=None,
        declared=original.declared,
        input=original.input,
        expected=original.expected,
        detects=original.detects,
    )
    selection = select(widened, V21, {"cap_scope": FLEET, "cap_in_method_2": CAP_AS_PRINTED})
    assert selection.applicability == "not-applicable"
    [mismatch] = selection.mismatches
    assert mismatch.source == "settled"
    assert mismatch.value_in_force == CAP_APPLIES


@pytest.mark.parametrize(
    ("a", "b", "equal"),
    [
        (2000, 2000, True),
        (2000, 2000.0, True),
        (2000, "2000", False),
        ("greater than the ceiling", "greater than the ceiling", True),
        ("greater than the ceiling", "greater than the ceiling ", False),
        (True, 1, False),
        (True, True, True),
    ],
)
def test_values_equal(a: Any, b: Any, equal: bool) -> None:
    assert values_equal(a, b) is equal


def test_warnings_for_unknown_names_and_values_outside_the_options(
    suite: Suite, declarations_for: LoadDeclarations
) -> None:
    values = {**TYPICAL_2_0, "ceiling_rule": "at the ceiling", "not_a_declaration": "x"}
    warnings = declaration_warnings(suite, declarations_for("2.0", values))
    assert any("not_a_declaration is not used" in w for w in warnings)
    assert any('"at the ceiling" for ceiling_rule is not among the options' in w for w in warnings)
