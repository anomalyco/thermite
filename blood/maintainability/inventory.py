"""Inventory production host sources from this checkout. See README for exclusions."""
import os
from pathlib import Path

os.chdir(Path(__file__).resolve().parents[2])

# Default to the matching basename.
aliases = {
    "cli": "main ask config render",
    "labels": "labels_text crossing",
    "store": "store_doc store_json",
    "project": "project_fetch",
    "engine": "lib recipes plan_cmd secret_cmd schema_cmd",
    "secrets": "chacha vault handles",
    "spec": "spec_check",
    "plugin": "plugin_fs plugin_manifest plugin_modules plugin_types",
    "scaffold": "openapi",
    "source": "typescript js_lex js_parse js_stmt js_type site",
    "eval": "eval_calls eval_declare eval_read eval_hooks",
    "apply": "apply_drive apply_change apply_run destroy",
    "JSON": "serde jv",
    "runtime": "vm",
    "tape": "tape_json",
}


def measure(text):
    for marker in ['test "', "priv fn thermite_saved_note("]:
        text = text.partition("\n" + marker)[0]
    lines = [line for line in text.splitlines() if line.strip() and not line.lstrip().startswith("//")]
    return len(lines), sum(len(line.encode()) for line in lines)


def inventory():
    rows = {}
    for folder in ("blood/thermite", "blood/runtime", "blood/pkg/jv"):
        for path in Path(folder).rglob("*.blood"):
            if path.stem.endswith("_tests") or path.stem in {
                "package", "embedded", "scaffold_templates", "plugin_dump"
            }:
                continue
            name = path.relative_to(folder).with_suffix("").parts[0]
            if path.stem == "site":
                name = "site"
            if folder.endswith("jv"):
                name = "jv"
            if folder.endswith("runtime") and not name.startswith("tape"):
                name = "runtime"
            label = next((k for k, v in aliases.items() if name in v.split()), name)
            row = rows.setdefault(label, [0, 0])
            for i, n in enumerate(measure(path.read_text())):
                row[i] += n
    print("| Module | Lines | Bytes |")
    print("|---|---:|---:|")
    for label, row in sorted(rows.items()):
        print("|", label, "|", " | ".join(map(str, row)), "|")
    print("| Total |", " | ".join(str(sum(c)) for c in zip(*rows.values())), "|")


def dependencies():
    for folder in sorted(Path("blood/pkg").iterdir()):
        if folder.is_dir() and folder.name != "jv":
            for ext in ("blood", "c", "h"):
                files = list(folder.rglob("*." + ext))
                print(folder.name, ext, len(files), "files,", sum(p.stat().st_size for p in files), "bytes")


inventory()
dependencies()
