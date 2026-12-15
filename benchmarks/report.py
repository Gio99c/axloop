"""Generate Markdown from a complete, matched run. No browser, API or third-party packages."""
import argparse
import json
from pathlib import Path
from statistics import mean, median

MODES = ("axloop", "screenshot")


def load(folder):
    config = json.loads((folder / "protocol.json").read_text())
    rows = {mode: [] for mode in MODES}
    seen = set()
    for i, task, seed, limit in config["manifest"]:
        if i in seen:
            raise ValueError(f"Duplicate manifest index {i}")
        seen.add(i)
        for mode in MODES:
            path = folder / f"{i:04}-{mode}.json"
            if not path.exists():
                raise ValueError(f"Incomplete run. Missing {path.name}")
            r = json.loads(path.read_text())
            if (r["index"], r["task"], r["seed"], r["mode"]) != (i, task, seed, mode):
                raise ValueError(f"Unexpected episode in {path}")
            if (not 0 < len(r["steps"]) <= limit or r["success"] != (r["reward"] > 0)
                    or r["status"] not in ("stop", "terminal", "limit")):
                raise ValueError(f"Invalid grade or step count in {path}")
            rows[mode].append(r)
        a, b = [rows[m][-1] for m in MODES]
        if a["goal"] != b["goal"] or a["browser"] != b["browser"]:
            raise ValueError(f"Unmatched goal or browser at {i}")
    models = {s["model"] for group in rows.values() for r in group for s in r["steps"]}
    if len(models) != 1 or len({r["browser"] for group in rows.values() for r in group}) != 1:
        raise ValueError("Mixed model or browser versions")
    return config, rows, models.pop()


def report(folder):
    config, rows, model = load(folder)
    pairs = list(zip(*rows.values()))
    common = [i for i, (a, b) in enumerate(pairs) if a["success"] and b["success"]]
    print(f"## {config['suite']} · {len(pairs)} paired episodes\n")
    print(f"{model}, {config['effort']} effort · Chromium {pairs[0][0]['browser']} · "
          f"{config['platform']} · BrowserGym {config['browsergym']}\n")
    print("| Interface | Solved | Calls | Mean seconds (all) | Median seconds (shared wins) | Token USD | USD per success |")
    print("|---|---:|---:|---:|---:|---:|---:|")
    for mode, group in rows.items():
        steps = [s for r in group for s in r["steps"]]
        solved = sum(r["success"] for r in group)
        shared = f"{median(group[i]['seconds'] for i in common):.2f}" if common else "—"
        costs = [s["cost"] for s in steps]
        total = sum(costs) if None not in costs else None
        usd = f"{total:.5f}" if total is not None else "—"
        per = f"{total/solved:.5f}" if total is not None and solved else "—"
        print(f"| {mode} | {solved}/{len(group)} | {len(steps)} | {mean(r['seconds'] for r in group):.2f}"
              f" | {shared} | {usd} | {per} |")
    print(f"\nShared wins cover {len(common)} pairs. Cost includes failed attempts.\n")
    print("| Task | Seed | AXLoop | Screenshot |")
    print("|---|---:|---|---|")
    for a, b in pairs:
        def outcome(row):
            label = 'pass' if row['success'] else row['status']
            return f"{label} · {len(row['steps'])} calls · {row['seconds']:.2f}s"
        print(f"| {a['task']} | {a['seed']} | {outcome(a)} | {outcome(b)} |")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    report(parser.parse_args().folder)
