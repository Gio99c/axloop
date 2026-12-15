"""Generate Markdown from a complete, matched run. No browser, API or third-party packages."""
import argparse
import json
from pathlib import Path
from statistics import mean, median

MODES = ("axloop", "screenshot")
VISUAL = ("replay", "crop", "screenshot")


def load(folder):
    config = json.loads((folder / "protocol.json").read_text())
    modes = tuple(config.get("modes", MODES))
    if modes not in (MODES, VISUAL):
        raise ValueError("Unexpected comparison modes")
    rows = {mode: [] for mode in modes}
    arena = "webarena_verified" in config
    if arena and (modes != VISUAL or len(config["manifest"]) != 20):
        raise ValueError("Expected the complete 20-task Arena pilot")
    seen = set()
    for i, task, seed, limit in config["manifest"]:
        if i in seen:
            raise ValueError(f"Duplicate manifest index {i}")
        seen.add(i)
        for mode in modes:
            path = folder / f"{i:04}-{mode}.json"
            if not path.exists():
                raise ValueError(f"Incomplete run. Missing {path.name}")
            r = json.loads(path.read_text())
            if (r["index"], r["task"], r["seed"], r["mode"]) != (i, task, seed, mode):
                raise ValueError(f"Unexpected episode in {path}")
            if (not 0 < len(r["steps"]) <= limit or r["success"] != (r["reward"] > 0)
                    or r["status"] not in ("stop", "terminal", "limit")):
                raise ValueError(f"Invalid grade or step count in {path}")
            if arena:
                if (r.get("grade") not in {"success", "failure", "limit", "partial_match", "error"}
                        or (r["grade"] == "success") != r["success"]
                        or (r["status"] == "limit") != (r["grade"] == "limit")
                        or (r["status"] == "limit" and len(r["steps"]) != limit)):
                    raise ValueError(f"Inconsistent WebArena grade in {path}")
                if any(step["document_reset"] and step["kind"] != "full" for step in r["steps"]):
                    raise ValueError(f"Stale image base in {path}")
            rows[mode].append(r)
        if len({(rows[m][-1]["goal"], rows[m][-1]["browser"]) for m in modes}) != 1:
            raise ValueError(f"Unmatched goal or browser at {i}")
    models = {s["model"] for group in rows.values() for r in group for s in r["steps"]}
    if len(models) != 1 or len({r["browser"] for group in rows.values() for r in group}) != 1:
        raise ValueError("Mixed model or browser versions")
    return config, rows, models.pop()


def report(folder):
    config, rows, model = load(folder)
    pairs = list(zip(*rows.values()))
    common = [i for i, group in enumerate(pairs) if all(r["success"] for r in group)]
    print(f"## {config['suite']} · {len(pairs)} matched episodes\n")
    arena = "webarena_verified" in config
    grader = (f"WebArena-Verified {config['webarena_verified']}" if arena
              else f"BrowserGym {config['browsergym']}")
    print(f"{model}, {config['effort']} effort · Chromium {pairs[0][0]['browser']} · "
          f"{config['platform']} · {grader}\n")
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
    print(f"\nShared wins cover {len(common)} episodes. Cost includes completed failures.\n")
    if tuple(rows) == VISUAL:
        print("| Mode | Full frames | Patches | Unchanged | New PNG bytes | Total input tokens |")
        print("|---|---:|---:|---:|---:|---:|")
        for mode, group in rows.items():
            steps = [s for r in group for s in r["steps"]]
            counts = [sum(s["kind"] == k for s in steps) for k in ("full", "patch", "unchanged")]
            size = sum(s["png_bytes"] for s in steps)
            tokens = sum(s["usage"]["input_tokens"] for s in steps) if all(s["usage"] for s in steps) else "—"
            print(f"| {mode} | {counts[0]} | {counts[1]} | {counts[2]} | {size:,} | {tokens} |")
        replay = [s for r in rows['replay'] for s in r['steps']]
        if all("capture" in s for s in replay):
            boxes = [s["capture"] for s in replay if s["capture"]]
            area = sum((x2-x)*(y2-y) for x, y, x2, y2 in boxes)
            total = sum(s["viewport_pixels"] for s in replay)
            print(f"\nMirror captured {area:,}/{total:,} pixels ({area/total:.1%}). "
                  f"Skipped {len(replay)-len(boxes)}/{len(replay)} captures. "
                  "Pixel fidelity is tested separately. ", end="")
        else:
            scores = [s["equal_pixels"] for s in replay]
            same = sum(v == 1 for v in scores)
            print(f"\nExact frames {same}/{len(scores)}. Mean pixel agreement {mean(scores):.2%}. "
                  f"Lowest frame agreement {min(scores):.2%}. ", end="")
        print(f"Recorder event data {sum(s['event_bytes'] for s in replay):,} bytes before compression.\n")
    if arena:
        print("| Mode | Initial views and resets | Mean observation ms | Total model s | Total browser + grading s | Grade errors |")
        print("|---|---:|---:|---:|---:|---:|")
        for mode, group in rows.items():
            steps = [s for r in group for s in r["steps"]]
            resets = sum(s["document_reset"] for s in steps)
            observation = mean(s["observe_s"] for s in steps)
            model_time = sum(s["model_s"] for s in steps)
            other = sum(r["seconds"] for r in group) - model_time
            errors = sum(r["grade"] == "error" for r in group)
            print(f"| {mode} | {resets} | {observation*1000:.1f} | {model_time:.2f} | {other:.2f} | {errors} |")
        print()
    column = "Task revision" if arena else "Seed"
    print(f"| Task | {column} | " + " | ".join(rows) + " |")
    print("|---|---:|" + "---|" * len(rows))
    for group in pairs:
        def outcome(row):
            label = 'pass' if row['success'] else row.get('grade', row['status'])
            return f"{label} · {len(row['steps'])} {'call' if len(row['steps']) == 1 else 'calls'} · {row['seconds']:.2f}s"
        print(f"| {group[0]['task']} | {group[0]['seed']} | " + " | ".join(map(outcome, group)) + " |")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    report(parser.parse_args().folder)
