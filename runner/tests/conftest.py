"""Shared fixtures: the suite in this repository, an export with expected outputs, and a
helper that writes declarations files."""

from __future__ import annotations

import json
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest

from ecooking_validation.declarations import DeclarationsFile, load_declarations
from ecooking_validation.export import export
from ecooking_validation.suite import Suite, load_suite

from echo_adapter import EXPECTED_DIR_ENV

REPO_ROOT = Path(__file__).resolve().parents[2]
TESTS_DIR = Path(__file__).resolve().parent

WriteDeclarations = Callable[..., Path]
LoadDeclarations = Callable[..., DeclarationsFile]


@pytest.fixture(scope="session")
def suite() -> Suite:
    return load_suite(REPO_ROOT)


@pytest.fixture(scope="session")
def export_dir(suite: Suite, tmp_path_factory: pytest.TempPathFactory) -> Path:
    out = tmp_path_factory.mktemp("export") / "suite"
    export(suite, out, with_expected=True)
    return out


@pytest.fixture
def expected_env(export_dir: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.setenv(EXPECTED_DIR_ENV, str(export_dir))
    return export_dir


def declarations_document(version: str, values: dict[str, Any], methodology: str = "MECD") -> dict[str, Any]:
    return {
        "methodology": {"name": methodology, "version": version},
        "implementation": {"name": "runner-test", "version": "0.0.0", "build_hash": "test"},
        "declarations": values,
    }


@pytest.fixture
def write_declarations(tmp_path: Path) -> WriteDeclarations:
    def write(version: str, values: dict[str, Any], name: str = "declarations.json", **extra: Any) -> Path:
        path = tmp_path / name
        path.write_text(json.dumps(declarations_document(version, values, **extra)), encoding="utf-8")
        return path

    return write


@pytest.fixture
def declarations_for(suite: Suite, write_declarations: WriteDeclarations) -> LoadDeclarations:
    def make(version: str, values: dict[str, Any], **extra: Any) -> DeclarationsFile:
        return load_declarations(write_declarations(version, values, **extra), suite)

    return make


# A declaration set that makes most cases applicable: for each declaration, the value the
# first case in the suite assumes.
TYPICAL_2_0: dict[str, Any] = {
    "hourly_ceiling_wh": 2000,
    "ceiling_rule": "greater than the ceiling",
    "daily_ceiling_kwh": 48,
    "flagged_day_treatment": "treated as missing data, so the gap rule applies",
    "investigation_threshold": "share of flagged readings greater than 1%",
    "gap_fill": "25th percentile",
    "percentile_method": "linear interpolation between closest ranks (inclusive), as Excel PERCENTILE.INC",
    "percentile_basis": "daily totals on days with a record",
    "duplicate_rule": (
        "identical records collapse to one; empty records add nothing; conflicting values are an "
        "exception and the day counts as missing until resolved"
    ),
    "start_rule": "registration date of the end user, inclusive",
    "possible_data_unit": "device-days",
    "possible_data_start": "registration date of the end user",
    "mpe_reading": "activity emissions only",
    "leakage_option": "2% default (MECD v2.0 Option 2)",
    "cap_in_method_2": "applies (§7.4.2.1)",
    "cap_scope": "fleet, users = operational devices × household size",
    "cohort_reading": "cumulative cohort, five years from commissioning (text)",
    "annual_scaling": "scaled by D ÷ 365",
    "vintage_allocation_of_annual_terms": "by days in each year",
    "users_count": "devices included in the calculation",
}
