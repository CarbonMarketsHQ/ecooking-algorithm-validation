"""Load the test-vector suite: the vectors, the release and the git commit."""

from __future__ import annotations

import copy
import datetime
import hashlib
import json
import subprocess
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import jsonschema
import yaml

JSONObject = dict[str, Any]

VECTOR_SCHEMA = "vector.schema.json"
DECLARATIONS_SCHEMA = "declarations.schema.json"
REPORT_SCHEMA = "conformance-report.schema.json"


class SuiteError(Exception):
    """The suite cannot be found or one of its files is invalid."""


@dataclass(frozen=True)
class Declaration:
    """A choice a vector asks the developer to declare."""

    name: str
    meaning: str
    options: tuple[str, ...] | None
    settled: dict[str, str]


@dataclass(frozen=True)
class Detect:
    """An output a known wrong implementation produces for a case."""

    error: str
    output: JSONObject


@dataclass(frozen=True, eq=False)
class Case:
    """One case of a vector, with the vector-level context it needs."""

    vector: Vector
    case_id: str
    status: str
    description: str
    applies_to: tuple[str, ...] | None
    declared: JSONObject
    input: JSONObject
    expected: JSONObject
    detects: tuple[Detect, ...]

    @property
    def versions(self) -> tuple[str, ...]:
        """Methodology versions the case applies to."""
        if self.applies_to is not None:
            return self.applies_to
        return self.vector.versions

    def settled_value(self, name: str, version: str) -> str | None:
        """The value the vector fixes for a declaration in a version, if any."""
        declaration = self.vector.declarations.get(name)
        if declaration is None:
            return None
        return declaration.settled.get(version)

    def document(self) -> JSONObject:
        """The case as given to an implementation: everything except the expected outputs."""
        vector = self.vector
        doc: JSONObject = {
            "vector_id": vector.vector_id,
            "vector_version": vector.version,
            "case_id": self.case_id,
            "status": self.status,
            "layer": vector.layer,
            "methodology": vector.methodology,
            "versions": list(self.versions),
            "description": self.description,
            "declared": copy.deepcopy(self.declared),
            "input": copy.deepcopy(self.input),
            "parameters": copy.deepcopy(vector.parameters),
            "tolerance": copy.deepcopy(vector.tolerance),
            "outputs": list(self.expected),
        }
        if vector.method is not None:
            doc["method"] = vector.method
        return doc

    def expected_document(self) -> JSONObject:
        """The expected outputs of the case, kept apart from the case document."""
        return {
            "vector_id": self.vector.vector_id,
            "vector_version": self.vector.version,
            "case_id": self.case_id,
            "expected": copy.deepcopy(self.expected),
            "detects": [{"error": d.error, "output": copy.deepcopy(d.output)} for d in self.detects],
        }


@dataclass(frozen=True, eq=False)
class Vector:
    """One test vector file."""

    vector_id: str
    version: str
    title: str
    layer: int
    methodology: str
    versions: tuple[str, ...]
    method: str | None
    declarations: dict[str, Declaration]
    parameters: JSONObject
    tolerance: JSONObject
    path: Path
    cases: list[Case] = field(default_factory=list, repr=False)

    @property
    def tolerance_absolute(self) -> float:
        """The absolute tolerance for numeric outputs."""
        return float(self.tolerance["absolute"])


@dataclass(frozen=True)
class SuiteInfo:
    """Identifies the suite a run used."""

    release: str
    commit: str | None
    vectors_modified: bool | None
    vectors_sha256: str

    def as_json(self) -> JSONObject:
        return {
            "release": self.release,
            "commit": self.commit,
            "vectors_modified": self.vectors_modified,
            "vectors_sha256": self.vectors_sha256,
        }


def _is_suite_root(path: Path) -> bool:
    return (path / "VERSION").is_file() and (path / "vectors").is_dir() and (path / "schema" / VECTOR_SCHEMA).is_file()


def find_suite_root(start: Path | None = None) -> Path:
    """Find the suite from the working directory upwards, then beside the package."""
    here = (start or Path.cwd()).resolve()
    for candidate in (here, *here.parents):
        if _is_suite_root(candidate):
            return candidate
    beside = Path(__file__).resolve().parents[2]
    if _is_suite_root(beside):
        return beside
    raise SuiteError("cannot find the suite: run from inside it or pass --suite DIR")


def load_schema(root: Path, name: str) -> JSONObject:
    path = root / "schema" / name
    try:
        schema: JSONObject = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as err:
        raise SuiteError(f"cannot read schema {path}: {err}") from err
    return schema


def _declarations(raw: list[JSONObject]) -> dict[str, Declaration]:
    result: dict[str, Declaration] = {}
    for item in raw:
        options = item.get("options")
        result[item["name"]] = Declaration(
            name=item["name"],
            meaning=item["meaning"],
            options=tuple(options) if options is not None else None,
            settled=dict(item.get("settled", {})),
        )
    return result


def as_json_data(value: Any) -> Any:
    """YAML data as JSON would carry it: mapping keys as strings, dates as ISO 8601 strings.

    A vector can validate against the schema and still hold an unquoted date or a numeric
    key (``2025: 0.66``) that YAML reads as a date or an integer. An engine receives JSON, so
    the runner compares against the JSON form.
    """
    if isinstance(value, dict):
        return {_json_key(k): as_json_data(v) for k, v in value.items()}
    if isinstance(value, list):
        return [as_json_data(v) for v in value]
    if isinstance(value, datetime.date):
        return value.isoformat()
    return value


def _json_key(key: Any) -> str:
    if isinstance(key, bool) or key is None:
        return json.dumps(key)
    if isinstance(key, datetime.date):
        return key.isoformat()
    return str(key)


def _load_vector(path: Path, schema: JSONObject) -> Vector:
    try:
        raw = as_json_data(yaml.safe_load(path.read_text(encoding="utf-8")))
    except (OSError, yaml.YAMLError) as err:
        raise SuiteError(f"cannot read {path.name}: {err}") from err
    try:
        jsonschema.validate(raw, schema)
    except jsonschema.ValidationError as err:
        location = "/".join(str(p) for p in err.absolute_path)
        raise SuiteError(f"{path.name} does not match the vector schema at {location}: {err.message}") from err
    methodology = raw["methodology"]
    vector = Vector(
        vector_id=raw["id"],
        version=raw["version"],
        title=raw["title"],
        layer=raw["layer"],
        methodology=methodology["name"],
        versions=tuple(methodology["versions"]),
        method=methodology.get("method"),
        declarations=_declarations(raw.get("declarations", [])),
        parameters=raw.get("parameters", {}),
        tolerance=raw["tolerance"],
        path=path,
    )
    for item in raw["cases"]:
        applies_to = item.get("applies_to")
        vector.cases.append(
            Case(
                vector=vector,
                case_id=item["id"],
                status=item["status"],
                description=item["description"],
                applies_to=tuple(applies_to) if applies_to is not None else None,
                declared=item.get("declared") or {},
                input=item["input"],
                expected=item["expected"],
                detects=tuple(Detect(d["error"], d["output"]) for d in item.get("detects", [])),
            )
        )
    return vector


@dataclass(frozen=True)
class Suite:
    """The vectors and the files that identify them."""

    root: Path
    vectors: list[Vector]

    @property
    def cases(self) -> list[Case]:
        return [case for vector in self.vectors for case in vector.cases]

    @property
    def release(self) -> str:
        return (self.root / "VERSION").read_text(encoding="utf-8").strip()

    def schema(self, name: str) -> JSONObject:
        return load_schema(self.root, name)

    def info(self) -> SuiteInfo:
        return SuiteInfo(
            release=self.release,
            commit=_git(self.root, "rev-parse", "HEAD"),
            vectors_modified=_vectors_modified(self.root),
            vectors_sha256=self.vectors_sha256(),
        )

    def vectors_sha256(self) -> str:
        """SHA-256 over the vector files, in name order, so a run can be tied to its inputs."""
        digest = hashlib.sha256()
        for vector in self.vectors:
            digest.update(vector.path.name.encode("utf-8") + b"\0")
            digest.update(vector.path.read_bytes() + b"\0")
        return digest.hexdigest()


def load_suite(root: Path) -> Suite:
    """Load and validate every vector under ``root/vectors``."""
    if not _is_suite_root(root):
        raise SuiteError(f"{root} is not a suite: it needs VERSION, vectors/ and schema/{VECTOR_SCHEMA}")
    schema = load_schema(root, VECTOR_SCHEMA)
    vectors = [_load_vector(p, schema) for p in sorted((root / "vectors").glob("*.yaml"))]
    if not vectors:
        raise SuiteError(f"no vectors in {root / 'vectors'}")
    seen: set[str] = set()
    for case in (c for v in vectors for c in v.cases):
        if case.case_id in seen:
            raise SuiteError(f"case id {case.case_id} appears more than once")
        seen.add(case.case_id)
    return Suite(root=root, vectors=vectors)


def _git(root: Path, *args: str) -> str | None:
    try:
        done = subprocess.run(
            ["git", "-C", str(root), *args],
            capture_output=True,
            text=True,
            check=False,
            timeout=10,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    if done.returncode != 0:
        return None
    return done.stdout.strip()


def _vectors_modified(root: Path) -> bool | None:
    status = _git(root, "status", "--porcelain", "--", "vectors", "VERSION")
    if status is None:
        return None
    return status != ""
