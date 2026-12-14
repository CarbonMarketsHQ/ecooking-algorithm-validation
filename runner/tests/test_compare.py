"""Comparison rules for outputs."""

from __future__ import annotations

import math
from typing import Any

import pytest

from ecooking_validation.compare import compare, verdict_for

TOL = 0.0005


@pytest.mark.parametrize(
    ("expected", "got", "passes"),
    [
        (4.05, 4.05, True),
        (4.05, 4.0505, True),  # at the tolerance, inclusive
        (4.05, 4.0495, True),
        (4.05, 4.0506, False),
        (4.0, 4, True),  # an integer output compared with a decimal expectation
        (4.05, "4.05", False),
        (4.05, True, False),
        (0.0, math.nan, False),
        (5, 5, True),  # counts match exactly
        (5, 5.0, True),
        (5, 5.0001, False),
        (5, True, False),
        (True, True, True),
        (True, 1, False),
        (False, None, False),
        ("fill", "fill", True),
        ("fill", "Fill", False),
        ([], [], True),
        ([1.0, 2.0], [1.0002, 2.0], True),
        ([1.0, 2.0], [1.0], False),
        ([{"hour": 12}], [{"hour": 12, "extra": 1}], True),
    ],
)
def test_rules(expected: Any, got: Any, passes: bool) -> None:
    assert (not compare(expected, got, TOL)) is passes


def test_extra_output_keys_are_ignored() -> None:
    assert compare({"a": 1.0}, {"a": 1.0, "b": 2}, TOL) == []


def test_missing_keys_alone_give_missing() -> None:
    differences = compare({"a": 1.0, "b": {"c": 2}}, {"b": {}}, TOL)
    assert [(d.path, d.kind) for d in differences] == [("a", "missing"), ("b.c", "missing")]
    assert verdict_for(differences) == "missing"


def test_a_wrong_value_gives_failed_even_with_missing_keys() -> None:
    differences = compare({"a": 1.0, "b": 2.0}, {"b": 3.0}, TOL)
    assert verdict_for(differences) == "failed"


def test_paths_name_nested_items() -> None:
    expected = {"flags": [{"hour": 12, "reason": "above hourly ceiling"}]}
    got = {"flags": [{"hour": 13, "reason": "above hourly ceiling"}]}
    [difference] = compare(expected, got, TOL)
    assert difference.path == "flags[0].hour"
    assert difference.kind == "value"


def test_difference_hides_expected_when_asked() -> None:
    [difference] = compare({"a": 1.0}, {"a": 2.0}, TOL)
    assert difference.as_json(show_expected=False) == {"path": "a", "kind": "value", "got": 2.0}
    assert difference.as_json(show_expected=True)["expected"] == 1.0
