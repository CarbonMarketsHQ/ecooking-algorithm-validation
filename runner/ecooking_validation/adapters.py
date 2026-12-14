"""Adapters connect the runner to the implementation under test.

Two forms are accepted on the command line:

- ``cmd:<shell command>``: the command runs once per case, reads one case document as
  JSON on standard input and prints one JSON object of outputs on standard output. A
  non-zero exit status, a timeout or output that is not a JSON object is an error.
- ``py:<module>:<function>``: the function is called once per case with the case document
  as a dict and returns a dict of outputs. An exception or a return value that is not a
  JSON object is an error.
"""

from __future__ import annotations

import copy
import importlib
import json
import math
import subprocess
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any, Protocol

from ecooking_validation.suite import JSONObject

_STDERR_TAIL = 2000


class AdapterError(Exception):
    """The adapter crashed or returned something that is not a JSON object."""


class Adapter(Protocol):
    """Anything that turns a case document into an output object."""

    @property
    def spec(self) -> str: ...

    def __call__(self, case: JSONObject) -> JSONObject: ...


def _object(value: Any, origin: str) -> JSONObject:
    if not isinstance(value, dict):
        raise AdapterError(f"{origin} is not a JSON object but {type(value).__name__}")
    if not all(isinstance(k, str) for k in value):
        raise AdapterError(f"{origin} has keys that are not strings")
    return value


def _reject_constant(name: str) -> float:
    # NaN and Infinity are not JSON, but some languages print them. Keep them as floats so
    # that the comparison reports a wrong value rather than an adapter error.
    return math.nan if name == "NaN" else (math.inf if name == "Infinity" else -math.inf)


@dataclass(frozen=True)
class CommandAdapter:
    """Runs a shell command per case."""

    command: str
    timeout: float = 60.0

    @property
    def spec(self) -> str:
        return f"cmd:{self.command}"

    def __call__(self, case: JSONObject) -> JSONObject:
        try:
            done = subprocess.run(
                self.command,
                shell=True,
                input=json.dumps(case, ensure_ascii=False),
                capture_output=True,
                text=True,
                timeout=self.timeout,
                check=False,
            )
        except subprocess.TimeoutExpired as err:
            raise AdapterError(f"command timed out after {self.timeout:g} s") from err
        except OSError as err:
            raise AdapterError(f"command could not start: {err}") from err
        if done.returncode != 0:
            message = f"command exited with status {done.returncode}"
            tail = done.stderr.strip()[-_STDERR_TAIL:]
            raise AdapterError(f"{message}: {tail}" if tail else message)
        try:
            output = json.loads(done.stdout, parse_constant=_reject_constant)
        except json.JSONDecodeError as err:
            raise AdapterError(f"standard output is not valid JSON: {err}") from err
        return _object(output, "standard output")


@dataclass(frozen=True)
class PythonAdapter:
    """Calls a Python function per case."""

    target: str
    function: Callable[[JSONObject], Any]

    @property
    def spec(self) -> str:
        return f"py:{self.target}"

    def __call__(self, case: JSONObject) -> JSONObject:
        try:
            result = self.function(copy.deepcopy(case))
        except Exception as err:
            raise AdapterError(f"{type(err).__name__}: {err}") from err
        output = _object(result, "return value")
        try:
            # A round trip through JSON gives the runner the same types a command adapter
            # would, and rejects values JSON cannot carry.
            round_trip: JSONObject = json.loads(json.dumps(output), parse_constant=_reject_constant)
        except (TypeError, ValueError) as err:
            raise AdapterError(f"return value cannot be written as JSON: {err}") from err
        return round_trip


def load_adapter(spec: str, timeout: float = 60.0) -> Adapter:
    """Build an adapter from ``cmd:<command>`` or ``py:<module>:<function>``."""
    kind, _, rest = spec.partition(":")
    if kind == "cmd" and rest.strip():
        return CommandAdapter(rest, timeout)
    if kind == "py":
        module_name, _, function_name = rest.rpartition(":")
        if not module_name or not function_name:
            raise AdapterError("a Python adapter is written py:<module>:<function>")
        try:
            module = importlib.import_module(module_name)
        except ImportError as err:
            raise AdapterError(f"cannot import {module_name}: {err}") from err
        function = getattr(module, function_name, None)
        if not callable(function):
            raise AdapterError(f"{module_name} has no function {function_name}")
        return PythonAdapter(rest, function)
    raise AdapterError("an adapter is written cmd:<shell command> or py:<module>:<function>")
