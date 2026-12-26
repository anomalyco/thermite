"""Check the local Blood workspace, emitting one JSON object per diagnostic."""
import argparse
from difflib import get_close_matches
import json
import re
import os
from pathlib import Path
import shutil
import subprocess
import sys

WORKSPACE = Path(__file__).resolve().parents[1]


def emit(code, at, message, fix, **extra):
    print(json.dumps(dict(code=code, at=at, message=message, fix=fix, **extra), ensure_ascii=False))


def compiler():
    binary = Path(os.getenv("BLOOD") or shutil.which("blood") or Path.home() / ".local/blood/blood").absolute()
    setup = "Install the pinned toolchain as described in blood/CONTRIBUTING.md."
    try:
        version = subprocess.check_output([binary, "--version"], text=True, stderr=subprocess.STDOUT).strip()
    except (OSError, subprocess.CalledProcessError) as error:
        emit("E_COMPILER", str(binary), str(error), setup)
        return
    if not version.startswith("blood 0.0.23 ("):
        emit("E_VERSION", str(binary), f"Expected the pinned Blood compiler; got {version}.", setup)
        return
    default_store = binary.resolve().parent / "std-store"
    if not (default_store / "sysroot.k2").is_file():
        win_store = binary.resolve().parent.parent / "share" / "blood" / "std-store"
        if (win_store / "sysroot.k2").is_file():
            default_store = win_store
    store = Path(os.environ.get("BLOOD_STD_STORE", default_store)).absolute()
    if not (store / "sysroot.k2").is_file():
        emit("E_STD_STORE", str(store), "Missing Blood standard library (sysroot.k2).", setup)
        return
    os.environ["BLOOD_STD_STORE"] = str(store)
    return binary


def advice(item, snippet):
    # A fix is a suggestion, never an automatic edit. Use only candidates the
    # compiler named; keep its own diagnostic alongside an enriched suggestion.
    code, message = item["code"], item["message"]
    if code == "unknown_field" and ": it has " in message:
        wrong = snippet.rsplit(".", 1)[-1]
        fields = re.findall(r"`([^`]+)`", message.partition(": it has ")[2])
        near = get_close_matches(wrong, fields, n=2, cutoff=0.8)
        if len(near) == 1:
            return f"Did you mean `{near[0]}` instead of `{wrong}`?"
    if code == "moved_read_param" and re.fullmatch(r"\w+(?:\.\w+)+", snippet):
        return f"If the caller retains ownership, clone just the field: `{snippet}.clone()`."
    if code == "non_exhaustive_match":
        missing = re.search(r"no arm matches `([^`]+)`", message)
        if missing:
            return f"Add an explicit arm for `{missing[1]}` to this match."
    if code == "type_mismatch":
        types = re.search(r"expected `([^`]+)`, found `([^`]+)`", message)
        if types:
            expected, found = types.groups()
            return f"Supply a `{expected}` expression here instead of `{found}`, or correct the declared type."
    return item.get("fix") or "Check this expression against its declaration; see blood/CONTRIBUTING.md."


def diagnostic(item):
    span = item.get("span") or {}
    path = span.get("file") or item.get("symbol", "")
    at = path
    if path.endswith(".blood"):
        file = Path(path)
        if not file.is_absolute():
            file = WORKSPACE / file
        at = str(file)
        if span.get("line"):
            at += f":{span['line']}:{span['col']}"
    emit(item["code"], at, item["message"],
         advice(item, span.get("snippet", "")), compiler_fix=item.get("fix"),
         symbol=item.get("symbol"), notes=item.get("notes", []), span=span)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", nargs="?", type=Path, help="check just this .blood file (relative to cwd)")
    parser.add_argument("-k", help="also run Blood tests matching this text")
    args = parser.parse_args()
    binary = compiler()
    if not binary:
        return 2
    scratch = WORKSPACE.parent / "target" / "blood-check"
    scratch.mkdir(parents=True, exist_ok=True)
    os.environ["TMPDIR"] = str(scratch)
    commands = [["check"]]
    if args.file:
        file = args.file.resolve()
        if not file.is_relative_to(WORKSPACE) or file.suffix != ".blood" or not file.is_file():
            emit("E_SOURCE", str(file), "Expected a Blood workspace source file.",
                 f"Choose a .blood file under {WORKSPACE}, or omit the path to check everything.")
            return 2
        commands[0].append(str(file.relative_to(WORKSPACE)))
    if args.k:
        commands.append(["test", "-k", args.k])
    for command in commands:
        result = subprocess.run([binary, *command, "--json"], cwd=WORKSPACE, text=True, capture_output=True)
        try:
            report = json.loads(result.stdout)
        except ValueError:
            emit("E_OUTPUT", str(binary), result.stderr or result.stdout or f"exit {result.returncode}",
                 f"Run blood {' '.join(command)} in {WORKSPACE} to inspect the compiler output.")
            return 1
        if result.returncode or not report.get("ok"):
            for item in report.get("diagnostics", []):
                diagnostic(item)
            if not report.get("diagnostics"):
                emit("E_BLOOD", str(WORKSPACE), report.get("message", f"blood {command[0]} failed"),
                     f"Run blood {' '.join(command)} in {WORKSPACE}.", report=report, stderr=result.stderr)
            return 1
        if command[0] == "test" and not report.get("passed"):
            emit("E_NO_TEST", str(WORKSPACE), f"No tests passed for {args.k!r}.",
                 "Choose a substring from a test name, e.g. -k 'a duration is written'.")
            return 1
        print(json.dumps({"ok": True, "command": command, **{
            k: report[k] for k in ("checked", "passed", "elapsed_ms") if k in report
        }}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
