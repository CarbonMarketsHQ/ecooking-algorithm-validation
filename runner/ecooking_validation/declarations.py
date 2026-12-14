"""The developer's declarations file, and the template that helps write it."""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import jsonschema
import yaml

from ecooking_validation.selection import values_equal
from ecooking_validation.suite import DECLARATIONS_SCHEMA, JSONObject, Suite, SuiteError, as_json_data


class DeclarationsError(Exception):
    """The declarations file cannot be read or does not match its schema."""


@dataclass(frozen=True)
class DeclarationsFile:
    """A parsed declarations file and the digest of its bytes."""

    path: Path
    sha256: str
    methodology_name: str
    methodology_version: str
    implementation: JSONObject
    values: JSONObject


def load_declarations(path: Path, suite: Suite) -> DeclarationsFile:
    """Read a JSON or YAML declarations file and validate it against its schema."""
    try:
        data = path.read_bytes()
    except OSError as err:
        raise DeclarationsError(f"cannot read {path}: {err}") from err
    try:
        raw = as_json_data(yaml.safe_load(data.decode("utf-8")))
    except (UnicodeDecodeError, yaml.YAMLError) as err:
        raise DeclarationsError(f"{path} is neither JSON nor YAML: {err}") from err
    try:
        schema = suite.schema(DECLARATIONS_SCHEMA)
    except SuiteError as err:
        raise DeclarationsError(str(err)) from err
    try:
        jsonschema.validate(raw, schema)
    except jsonschema.ValidationError as err:
        location = "/".join(str(p) for p in err.absolute_path) or "the top level"
        raise DeclarationsError(f"{path} does not match {DECLARATIONS_SCHEMA} at {location}: {err.message}") from err
    return DeclarationsFile(
        path=path,
        sha256=hashlib.sha256(data).hexdigest(),
        methodology_name=raw["methodology"]["name"],
        methodology_version=raw["methodology"]["version"],
        implementation=dict(raw["implementation"]),
        values=dict(raw["declarations"]),
    )


@dataclass
class _Entry:
    meanings: dict[str, str]
    options: list[str]
    case_values: list[tuple[Any, list[str]]]
    settled: Any


def _add_case_value(entry: _Entry, value: Any, case_id: str) -> None:
    for known, cases in entry.case_values:
        if values_equal(known, value):
            cases.append(case_id)
            return
    entry.case_values.append((value, [case_id]))


def catalogue(suite: Suite, version: str) -> dict[str, _Entry]:
    """Every declaration used by a vector that covers ``version``, merged across vectors."""
    entries: dict[str, _Entry] = {}
    for vector in suite.vectors:
        if version not in vector.versions:
            continue
        for declaration in vector.declarations.values():
            entry = entries.setdefault(declaration.name, _Entry({}, [], [], None))
            entry.meanings[vector.vector_id] = declaration.meaning
            for option in declaration.options or ():
                if option not in entry.options:
                    entry.options.append(option)
            if version in declaration.settled and entry.settled is None:
                entry.settled = declaration.settled[version]
        for case in vector.cases:
            if version not in case.versions:
                continue
            for name, value in case.declared.items():
                entry = entries.setdefault(name, _Entry({}, [], [], None))
                _add_case_value(entry, value, case.case_id)
    return dict(sorted(entries.items()))


def template(suite: Suite, version: str) -> JSONObject:
    """A declarations file to fill in, with a guide to every declaration.

    Declarations the vectors settle for ``version`` are left out of ``declarations`` and
    marked in the guide. The runner ignores the guide.
    """
    if not any(version in v.versions for v in suite.vectors):
        known = sorted({ver for v in suite.vectors for ver in v.versions})
        raise SuiteError(f"no vector covers version {version}. Versions in the suite: {', '.join(known)}")
    methodology = sorted({v.methodology for v in suite.vectors if version in v.versions})[0]
    entries = catalogue(suite, version)
    guide: JSONObject = {}
    for name, entry in entries.items():
        guide[name] = {
            "meaning": entry.meanings,
            "options": entry.options,
            "values_in_cases": [{"value": v, "cases": c} for v, c in entry.case_values],
            "settled_for_version": entry.settled,
        }
    return {
        "methodology": {"name": methodology, "version": version},
        "implementation": {"name": "", "version": "", "build_hash": ""},
        "declarations": {name: None for name, entry in entries.items() if entry.settled is None},
        "guide": guide,
    }


def _show(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False)


def declaration_warnings(suite: Suite, declarations: DeclarationsFile) -> list[str]:
    """Declared values the suite does not expect: unknown names, values outside the options,
    and values given for a declaration the vectors settle for this version."""
    version = declarations.methodology_version
    entries = catalogue(suite, version)
    warnings: list[str] = []
    for name, value in declarations.values.items():
        if value is None:
            continue
        entry = entries.get(name)
        if entry is None:
            warnings.append(f"declaration {name} is not used by any vector for version {version}")
        elif entry.settled is not None:
            if not values_equal(value, entry.settled):
                warnings.append(
                    f"declaration {name} is settled for version {version} as {_show(entry.settled)}, "
                    f"so the declared value {_show(value)} is ignored"
                )
        elif entry.options and not any(values_equal(value, o) for o in entry.options):
            warnings.append(f"declared value {_show(value)} for {name} is not among the options the vectors list")
    return warnings
