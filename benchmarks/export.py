"""Export only the metrics needed for an independently checkable report."""
import argparse
import hashlib
import json
from pathlib import Path

from report import load


def export(source, target):
    protocol, rows, _ = load(source)
    target.mkdir(parents=True, exist_ok=True)
    (target / "protocol.json").write_text(json.dumps(protocol, indent=2) + "\n")
    for mode, group in rows.items():
        for row in group:
            data = {field: row[field] for field in ("index", "task", "seed", "mode", "browser",
                    "status", "success", "reward", "seconds", "reset_s")}
            if "grade" in row:
                data["grade"] = row["grade"]
            data["goal"] = hashlib.sha256(row["goal"].encode()).hexdigest()
            data["steps"] = []
            for step in row["steps"]:
                fields = ("model", "usage", "cost", "observe_s", "env_s", "model_s", "reward",
                          "kind", "box", "pixels", "png_bytes", "snapshots", "events", "event_bytes",
                          "equal_pixels", "mean_channel_error", "visited", "capture", "viewport_pixels",
                          "document_reset")
                entry = {k: step[k] for k in fields if k in step}
                data["steps"].append(entry)
            path = target / f"{row['index']:04}-{mode}.json"
            path.write_text(json.dumps(data, indent=2) + "\n")
    load(target)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("target", type=Path)
    args = parser.parse_args()
    if args.target.resolve() == args.source.resolve():
        parser.error("Use a separate output directory")
    export(args.source, args.target)
