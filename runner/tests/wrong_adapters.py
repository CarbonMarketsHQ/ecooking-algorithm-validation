"""TEST-ONLY ADAPTERS that answer wrongly on purpose. They exist only to test the runner.

Like ``echo_adapter``, they compute nothing and are never implementations. Each starts
from the expected outputs and spoils them in a known way, so the tests can check that the
runner reports the failure and names a known error where the vector lists one.
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any

from echo_adapter import EXPECTED_DIR_ENV, detects_for, expected_for


def add_one(value: Any) -> Any:
    """Every number, at any depth, plus 1. Booleans and strings are left alone."""
    if isinstance(value, bool) or value is None or isinstance(value, str):
        return value
    if isinstance(value, int | float):
        return value + 1
    if isinstance(value, list):
        return [add_one(v) for v in value]
    if isinstance(value, dict):
        return {k: add_one(v) for k, v in value.items()}
    raise TypeError(type(value).__name__)


def plus_one(case: dict[str, Any]) -> dict[str, Any]:
    """The expected outputs with 1 added to every number. Test use only."""
    expected = expected_for(case["case_id"], Path(os.environ[EXPECTED_DIR_ENV]))
    result: dict[str, Any] = add_one(expected)
    return result


def spoil(expected: dict[str, Any], wrong: dict[str, Any]) -> dict[str, Any]:
    """What a known wrong implementation returns: the expected outputs with the wrong values
    laid over them, or the wrong values alone where they share no key with the expected
    outputs (for example a number returned where an error message is expected)."""
    if not set(wrong) & set(expected):
        return dict(wrong)
    return {**expected, **wrong}


def first_known_error(case: dict[str, Any]) -> dict[str, Any]:
    """The case's first known wrong output, from its detects list. Test use only."""
    directory = Path(os.environ[EXPECTED_DIR_ENV])
    expected = expected_for(case["case_id"], directory)
    detects = detects_for(case["case_id"], directory)
    return spoil(expected, detects[0]["output"]) if detects else expected


def crash(case: dict[str, Any]) -> dict[str, Any]:
    """Always raises, to test the error verdict. Test use only."""
    raise RuntimeError(f"deliberate failure on {case['case_id']}")
