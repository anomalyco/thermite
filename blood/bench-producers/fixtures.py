"""Seeded workloads with expected answers computed independently of the lookup."""
from random import Random


def fixtures(out):
    for workload in ("random", "paths", "deferred"):
        rng = Random(42)
        planned = [f"stack/界.app:node-{100000+i}" for i in range(12000)]
        deferred = {}
        if workload == "paths":
            planned = [key + suffix for key in planned[:3000]
                       for suffix in ("", ".spec", ".spec[0]", ".spec[0].é")]
        if workload == "deferred":
            for i in range(128):
                deferred[f"read:{1000+i}"] = [planned[i], planned[i+1]]
                deferred[f"read:{1000+i}.field"] = [planned[i+2]]
        with (out / f"{workload}.tsv").open("w") as f:
            for key in sorted(planned):
                print("p", key, sep="\t", file=f)
            for key in sorted(deferred):
                print("d", key, *deferred[key], sep="\t", file=f)
            for _ in range(12000):
                key = rng.choice(planned)
                if workload == "paths":
                    suffix = rng.choice([".value", "[5].address", ".tags[1].name", ".a.b[2].c.d[3].é"])
                    ref, expected = key + suffix, [key]
                elif workload == "deferred" and rng.randrange(2):
                    read = f"read:{rng.randrange(1000, 1128)}"
                    suffix = rng.choice(["", ".field", ".field[0].x", "[1]"])
                    ref = read + suffix
                    expected = deferred.get(ref, deferred[read])
                elif rng.randrange(2):
                    ref, expected = key + ".host", [key]
                else:
                    ref, expected = key + "x.host", []
                print("q", ref, *expected, sep="\t", file=f)
