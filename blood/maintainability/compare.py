"""Run under flock as in README. Only edits files from a disposable HEAD archive."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[2]
BLOOD = os.getenv("BLOOD") or shutil.which("blood") or str(Path.home() / ".local/blood/blood")
CHECK = [BLOOD, "check", "--json"]
TEST = [BLOOD, "test", "-k", "a duration is written", "--json"]
CASES = {
    "type": ("total: u64 = 0", "total: u64 = false"),
    "field": ("t.create.is_none()", "t.creat.is_none()"),
    "borrow": ("defaults.create.clone()", "defaults.create"),
    "enum": ('thermite.Action.Adopt => "adopt",', ""),
    "clock": ("total: u64 = 0", "total: u64 = thermite.now_ms()"),
}


def invoke(command, cwd, expect=True):
    start = time.perf_counter()
    result = subprocess.run(command, cwd=cwd, text=True, capture_output=True)
    elapsed = round(1000 * (time.perf_counter() - start), 1)
    if result.returncode and expect:
        raise RuntimeError(result.stderr + result.stdout[-4000:])
    if command == TEST and json.loads(result.stdout).get("passed") != 1:
        raise RuntimeError(f"expected one passing test: {result}")
    return elapsed, result


def diagnostics(result):
    report = json.loads(result.stdout)
    if report.get("diagnostics"):
        return report["diagnostics"]
    if result.returncode or not report.get("ok"):
        raise RuntimeError(result.stderr + result.stdout[:2000])
    return []


def benchmark(work):
    cwd = work / "blood"
    file = cwd / "thermite/timeouts.blood"
    original = file.read_text()
    invoke(CHECK, cwd)
    _, warm = invoke(TEST, cwd)
    data = {"warm_test": warm.stdout + warm.stderr, "edits_ms": [], "mistakes": {}}
    for n in range(1, 6):
        # Distinct value in the same arithmetic expression, preserving the result.
        file.write_text(original.replace("total: u64 = 0", f"total: u64 = {n} - {n}", 1))
        if file.read_text() == original:
            raise ValueError("duration initializer changed; update the edit")
        checked, _ = invoke(CHECK, cwd)
        tested, result = invoke(TEST, cwd)
        data["edits_ms"].append([checked, tested])
        data["last_test"] = result.stdout + result.stderr
    file.write_text(original)
    invoke(CHECK, cwd)
    for name, (old, new) in CASES.items():
        path = file.with_stem("model") if name == "enum" else file
        source = path.read_text()
        assert source.count(old) == 1, old
        line = source[:source.index(old)].count("\n") + 1
        path.write_text(source.replace(old, new))
        ms, result = invoke(CHECK, cwd, expect=False)
        messages = diagnostics(result)
        if result.returncode and not messages:
            raise RuntimeError(result.stderr)
        data["mistakes"][name] = dict(line=line, ms=ms, exit=result.returncode, compiler=messages)
        path.write_text(source)
        invoke(CHECK, cwd)
    return data


def verify_workflow(work):
    # Exercise the actual checker against a disposable workspace with its own store.
    folder = work / "blood/maintainability"
    folder.mkdir(exist_ok=True)
    checker = folder / "check.py"
    shutil.copyfile(Path(__file__).with_name("check.py"), checker)
    path = work / "blood/thermite/timeouts.blood"
    source = path.read_text()
    scoped = [BLOOD, "check", "thermite/timeouts.blood", "--json"]
    invoke(scoped, work / "blood")
    samples = []
    for n in range(6, 11):
        path.write_text(source.replace("total: u64 = 0", f"total: u64 = {n} - {n}", 1))
        elapsed, result = invoke(scoped, work / "blood")
        samples.append(elapsed)
    checked = json.loads(result.stdout)["checked"]
    probes = [
        (*CASES["type"], "u64"),
        (*CASES["field"], "`create`"),
        ("t.create.clone()", "t.create", "t.create.clone()"),
    ]
    for old, new, expected in probes:
        path.write_text(source.replace(old, new, 1))
        _, result = invoke([sys.executable, checker, path], work, expect=False)
        first = json.loads(result.stdout.splitlines()[0])
        line = source[:source.index(old)].count("\n") + 1
        if (result.returncode != 1 or not first["at"].startswith(f"{path}:{line}:")
                or expected not in first["fix"]):
            raise ValueError(result.stdout)
    path.write_text(source)
    _, result = invoke([sys.executable, checker, "-k", "a duration is written"], work)
    if json.loads(result.stdout.splitlines()[-1]).get("passed") != 1:
        raise ValueError(result.stdout)
    return {"checked": checked, "edits_ms": samples}


def main():
    os.chdir(ROOT)
    Path("target").mkdir(exist_ok=True)
    rev = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
    with tempfile.TemporaryDirectory(dir=ROOT / "target") as scratch:
        work = Path(scratch)
        files = ["blood/runtime", "blood/workspace.blood", "blood/pkg", "blood/thermite"]
        archive = subprocess.check_output(["git", "archive", rev, *files])
        subprocess.run(["tar", "xf", "-"], cwd=work, input=archive, check=True)
        os.environ["TMPDIR"] = str(work)
        report = {"blood": benchmark(work)}
        report["blood_file"] = verify_workflow(work)
        print(json.dumps({"revision": rev, **report}, indent=2).replace(str(work), "<copy>"))


if __name__ == "__main__":
    main()
