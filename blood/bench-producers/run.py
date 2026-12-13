"""Build isolated producer lookups and interleave them. No host or VM build."""
import argparse
import os
import shutil
import statistics
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
OUT = ROOT / "target/bench-producers"
HOST = ROOT / "blood/thermite"


def item(path, signature):
    text = path.read_text()
    start = text.index(signature)
    end = text.index("\n}", start)
    if text[:start].endswith("@inline\n"):
        start -= len("@inline\n")
    return text[start:end + 2] + "\n"


def harness(mixed):
    main = (HERE / "main.blood").read_text()
    if not mixed:
        return main
    extra = (HERE / "mixed.blood").read_text()
    return main.split("fn main()")[0] + extra


def blood(mixed, scans, host=HOST):
    project = OUT / "blood"
    src = project / "thermite"
    src.mkdir(parents=True, exist_ok=True)
    shutil.copytree(ROOT / "blood/pkg/jv", project / "jv", dirs_exist_ok=True)
    (project / "workspace.blood").write_text('Workspace { members: ["jv", "thermite"] }\n')
    (src / "package.blood").write_text("""Package {
    name: "thermite"
    entry: "thermite.main"
    deps: [Dep { name: "jv", caps: [] }]
    caps: [.Fs, .Env, .Stdio, .Tty, .Clock, .Time, .Zone, .Process, .Net, .Random, .Sleep]
    test_caps: []
}
""")
    (src / "main.blood").write_text(harness(mixed))
    model = host / "model.blood"
    action = next(line for line in model.read_text().splitlines()
                  if line.startswith("copy enum thermite.Action "))
    parts = [item(model, sig) for sig in (
        "struct thermite.DiffEntry ", "struct thermite.Planned ", "fn thermite.planned_none(",
        "struct thermite.PlannedEntry ", "struct thermite.NamesEntry ", "priv fn thermite_graph_slot(",
        "priv fn thermite_planned_slot(", "fn thermite.planned_index(")]
    parts += [item(host / "diag.blood", "fn thermite.cmp_str("),
              item(host / "plugin_types.blood", "copy enum thermite.ReplaceOrder "),
              item(host / "labels.blood", "fn thermite.is_under(")]
    if "priv fn thermite_graph_search(" in model.read_text():
        parts += [item(model, "priv fn thermite_graph_search("),
                  item(model, "priv fn thermite_deferred_index(")]
    (src / "model.blood").write_text("namespace thermite;\n" + action + "\n" + "".join(parts))
    prefix = item(host / "eval.blood", "fn thermite.PassState.producers(")
    variants = [("blood-prefix" if host == HOST else "blood-baseline", prefix)]
    if scans:
        scan = prefix[:prefix.index("    // Only a strict prefix")] + (HERE / "scan.blood.inc").read_text()
        variants.insert(0, ("blood-scan", scan))
    for name, body in variants:
        (src / "producer.blood").write_text("namespace thermite;\n" + body)
        subprocess.run([os.getenv("BLOOD", "blood"), "build", "thermite.main", "-o", OUT / name], cwd=project, check=True)


def measure(rounds, cpu, mixed, baseline, scans):
    names = ["blood-prefix"]
    if scans:
        names = ["blood-scan"] + names
    sizes = {"1000": 1000, "3000": 3000, "6000": 6000, "12000": 12000}
    if mixed:
        sizes = dict.fromkeys(["random", "paths", "deferred"], 12000)
    if baseline:
        names.append("blood-baseline")
    samples = {(name, n): [] for name in names for n in sizes}
    if cpu is not None:
        os.sched_setaffinity(0, {cpu})
    with (OUT / ("mixed.csv" if mixed else "samples.csv")).open("w") as log:
        print("round,variant,n,ns,hits", file=log)
        for r in range(rounds + 1):
            # Rotate positions. Round zero warms all binaries and is not summarized.
            pos = r % len(names)
            for name in names[pos:] + names[:pos]:
                output = subprocess.check_output([OUT / name], cwd=OUT, stderr=subprocess.STDOUT, text=True)
                for size, row in zip(sizes, output.splitlines(), strict=True):
                    n, elapsed, checked = row.split()
                    ns, hits = int(elapsed), int(checked)
                    if n != size or hits != sizes[n] or ns <= 0:
                        raise ValueError((name, row))
                    print(r, name, n, ns, hits, sep=",", file=log, flush=True)
                    if r:
                        samples[name, n].append(ns / 1e6)
    print("variant workload median_ms min_ms max_ms")
    for (name, n), times in samples.items():
        print(name, n, *(f"{x:.3f}" for x in (statistics.median(times), min(times), max(times))))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--rounds", type=int, default=8)
    parser.add_argument("--cpu", type=int)
    parser.add_argument("--mixed", action="store_true", help="use randomized prefix workloads")
    parser.add_argument("--prefix-only", action="store_true", help="skip quadratic scans")
    parser.add_argument("--baseline", help="also benchmark the Blood prefix code at this Git revision")
    args = parser.parse_args()
    if args.rounds < 1:
        parser.error("--rounds must be positive")
    (OUT / "tmp").mkdir(parents=True, exist_ok=True)
    os.environ["TMPDIR"] = str(OUT / "tmp")
    scans = not (args.mixed or args.prefix_only)
    if args.mixed:
        sys.dont_write_bytecode = True
        from fixtures import fixtures
        fixtures(OUT)
    if args.baseline:
        host = OUT / "baseline"
        host.mkdir(exist_ok=True)
        for name in ("model", "eval", "diag", "plugin_types", "labels"):
            path = f"blood/thermite/{name}.blood"
            (host / f"{name}.blood").write_bytes(subprocess.check_output(
                ["git", "show", f"{args.baseline}:{path}"], cwd=ROOT))
        blood(args.mixed, False, host)
    blood(args.mixed, scans)
    measure(args.rounds, args.cpu, args.mixed, args.baseline, scans)
