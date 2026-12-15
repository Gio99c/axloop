"""Replay a private pilot's saved replies. No API calls or generated code execution."""
import argparse
import json
from contextlib import closing
from pathlib import Path
from time import perf_counter

from PIL import ImageChops

import run
import visual


def verify(folder):
    bench, items = run.select("pilot")
    bundle = (run.ROOT / "dist/stream.js").read_text()
    run.identify(items, "pilot", bundle)
    total = captured = frames = misses = solved = 0
    elapsed = 0
    with visual.serve() as root:
        for index, spec in items:
            row = json.loads((folder / f"{index:04}-replay.json").read_text())
            actions = bench.high_level_action_set_args.make_action_set()
            with closing(spec.make_env(actions.to_python_code, Path("."))) as env:
                obs, _ = env.reset(seed=spec.task_seed)
                if (spec.task_name, spec.task_seed, obs["goal"]) != (row["task"], row["seed"], row["goal"]):
                    raise ValueError("Trace does not match task, seed or goal")
                with closing(visual.Mirror(env.unwrapped.page, bundle, root)) as mirror:
                    reward = 0
                    for turn, step in enumerate(row["steps"]):
                        h, w = obs["screenshot"].shape[:2]
                        start = perf_counter()
                        meta = mirror.observe([{"text": ""}], (w, h), turn)
                        elapsed += perf_counter() - start
                        fresh = mirror.capture((0, 0, w, h))
                        diff = ImageChops.difference(fresh, mirror.image).getbbox()
                        if diff:
                            misses += 1
                            print(f"{spec.task_name} turn {turn} mismatch {diff} capture {meta['capture']}")
                        total += w*h
                        frames += 1
                        if meta["capture"]:
                            x, y, x2, y2 = meta["capture"]
                            captured += (x2-x)*(y2-y)
                        try:
                            action = run.command(json.loads(step["reply"]), None, (w, h))
                            if action is None:
                                break
                            actions.to_python_code(action)
                        except (TypeError, ValueError):
                            action = "noop(0)"
                        obs, r, done, truncated, _ = env.step(action)
                        reward += r
                        if done or truncated:
                            break
                    solved += int(reward > 0)
                    print(f"{spec.task_name} reward {reward:g}, {frames} frames checked")
    print(f"Matched {frames-misses}/{frames}, captured {captured}/{total} pixels "
          f"({captured/total:.1%}), observation time {elapsed:.3f}s, "
          f"saved actions solved {solved}/{len(items)}")
    if misses:
        raise SystemExit(1)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    verify(parser.parse_args().folder)
