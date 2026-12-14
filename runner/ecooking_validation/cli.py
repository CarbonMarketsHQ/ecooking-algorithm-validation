"""Command line: export, declarations-template, run and report."""

from __future__ import annotations

import argparse
import json
import sys
from collections.abc import Sequence
from pathlib import Path
from typing import cast

from ecooking_validation import RUNNER_NAME, __version__
from ecooking_validation.adapters import AdapterError, load_adapter
from ecooking_validation.declarations import DeclarationsError, load_declarations, template
from ecooking_validation.export import ExportError, export
from ecooking_validation.report_md import render
from ecooking_validation.run import (
    LAYERS,
    Mode,
    ReportError,
    exit_status,
    run_suite,
    validate_report,
    write_report,
)
from ecooking_validation.suite import Suite, SuiteError, find_suite_root, load_suite

USAGE_ERROR = 2


def _suite(args: argparse.Namespace) -> Suite:
    root = Path(args.suite) if args.suite else find_suite_root()
    return load_suite(root.resolve())


def _cmd_export(args: argparse.Namespace) -> int:
    suite = _suite(args)
    index = export(suite, Path(args.out), with_expected=args.with_expected)
    what = "cases and expected outputs" if args.with_expected else "cases"
    print(f"Wrote {index['case_count']} {what} to {args.out}", file=sys.stderr)
    return 0


def _cmd_template(args: argparse.Namespace) -> int:
    suite = _suite(args)
    print(json.dumps(template(suite, args.version), indent=2, ensure_ascii=False))
    return 0


def _cmd_run(args: argparse.Namespace) -> int:
    suite = _suite(args)
    declarations = load_declarations(Path(args.declarations), suite)
    adapter = load_adapter(args.adapter, timeout=args.timeout)
    layers = (args.layer,) if args.layer is not None else LAYERS
    report = run_suite(suite, declarations, adapter, mode=cast(Mode, args.mode), layers=layers)
    out = Path(args.out) if args.out else None
    text = write_report(report, suite, out)
    if out is None:
        sys.stdout.write(text)
    counts = report["counts"]["by_verdict"]
    summary = ", ".join(f"{counts[v]} {v}" for v in counts)
    print(f"{report['counts']['in_scope']} cases in scope: {summary}", file=sys.stderr)
    for warning in report["warnings"]:
        print(f"warning: {warning}", file=sys.stderr)
    return exit_status(report)


def _cmd_report(args: argparse.Namespace) -> int:
    report = json.loads(Path(args.report).read_text(encoding="utf-8"))
    if args.validate:
        validate_report(report, _suite(args))
    try:
        text = render(report)
    except (KeyError, TypeError, AttributeError) as err:
        raise ReportError(f"{args.report} is not a conformance report (try --validate): {err!r}") from err
    if args.out:
        Path(args.out).write_text(text, encoding="utf-8")
    else:
        sys.stdout.write(text)
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m ecooking_validation",
        description="Run the metered electric-cooking test vectors against an implementation.",
    )
    parser.add_argument("--version", action="version", version=f"{RUNNER_NAME} {__version__}")
    suite_option = argparse.ArgumentParser(add_help=False)
    suite_option.add_argument(
        "--suite",
        metavar="DIR",
        help="suite root holding VERSION, vectors/ and schema/ (default: found from the working directory)",
    )
    commands = parser.add_subparsers(dest="command", required=True)

    p = commands.add_parser("export", parents=[suite_option], help="write one JSON file per case")
    p.add_argument("--out", required=True, metavar="DIR", help="new or empty directory")
    p.add_argument("--with-expected", action="store_true", help="also write expected/<case-id>.json")
    p.set_defaults(handler=_cmd_export)

    p = commands.add_parser(
        "declarations-template", parents=[suite_option], help="print a declarations file to fill in"
    )
    p.add_argument("--version", required=True, metavar="VERSION", help="methodology version, for example 2.1")
    p.set_defaults(handler=_cmd_template)

    p = commands.add_parser("run", parents=[suite_option], help="run the cases and write a conformance report")
    p.add_argument("--declarations", required=True, metavar="FILE", help="declarations file, JSON or YAML")
    p.add_argument("--adapter", required=True, metavar="ADAPTER", help="cmd:<shell command> or py:<module>:<function>")
    p.add_argument("--mode", choices=["self-test", "witnessed"], default="self-test")
    p.add_argument(
        "--layer",
        type=int,
        choices=LAYERS,
        help="run only layer 1 (telemetry to device energy) or layer 2 (energy to emission reductions)",
    )
    p.add_argument("--out", metavar="FILE", help="report file (default: standard output)")
    p.add_argument("--timeout", type=float, default=60.0, metavar="SECONDS", help="per case, for cmd adapters")
    p.set_defaults(handler=_cmd_run)

    p = commands.add_parser("report", parents=[suite_option], help="render a conformance report")
    p.add_argument("report", metavar="REPORT", help="report.json written by run")
    p.add_argument("--format", choices=["md"], default="md")
    p.add_argument("--out", metavar="FILE", help="output file (default: standard output)")
    p.add_argument("--validate", action="store_true", help="check the report against its schema first")
    p.set_defaults(handler=_cmd_report)
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        status: int = args.handler(args)
    except (SuiteError, DeclarationsError, AdapterError, ExportError, ReportError) as err:
        print(f"error: {err}", file=sys.stderr)
        return USAGE_ERROR
    except (OSError, json.JSONDecodeError) as err:
        print(f"error: {err}", file=sys.stderr)
        return USAGE_ERROR
    return status
