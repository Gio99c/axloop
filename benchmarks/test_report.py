"""Offline regression checks for the paired comparison."""
import contextlib
import io
import json
from pathlib import Path
import tempfile
import unittest

from report import load, report


class ReportTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)
        config = dict(suite="tiny", effort="low", platform="test", browsergym="fixture",
                      manifest=[[i, "mock", i, 5] for i in range(2)])
        (self.folder / "protocol.json").write_text(json.dumps(config))
        for mode in ("axloop", "screenshot"):
            for i in range(2):
                win = not (mode == "axloop" and i == 1)
                row = dict(index=i, task="mock", goal="Select", browser="1", seed=i,
                           mode=mode, success=win, status="terminal" if win else "stop",
                           seconds=5 if win else 1, reward=int(win),
                           steps=[dict(model="test", cost=0.01)])
                (self.folder / f"{i:04}-{mode}.json").write_text(json.dumps(row))

    def test_denominators(self):
        text = io.StringIO()
        with contextlib.redirect_stdout(text):
            report(self.folder)
        self.assertIn("axloop | 1/2 | 2 | 3.00 | 5.00 | 0.02000 | 0.02000", text.getvalue())

    def test_incomplete(self):
        (self.folder / "0001-axloop.json").unlink()
        with self.assertRaisesRegex(ValueError, "Incomplete"):
            load(self.folder)

    def test_mismatch(self):
        path = self.folder / "0000-axloop.json"
        row = json.loads(path.read_text())
        for field in ("goal", "browser", "seed"):
            path.write_text(json.dumps({**row, field: "different"}))
            with self.assertRaises(ValueError):
                load(self.folder)

    def test_missing_cost(self):
        path = self.folder / "0000-axloop.json"
        row = json.loads(path.read_text())
        row["steps"][0]["cost"] = None
        path.write_text(json.dumps(row))
        text = io.StringIO()
        with contextlib.redirect_stdout(text):
            report(self.folder)
        self.assertIn("axloop | 1/2 | 2 | 3.00 | 5.00 | — | —", text.getvalue())

    def test_requires_all_three_visual_arms(self):
        path = self.folder / "protocol.json"
        config = json.loads(path.read_text())
        config["modes"] = ["replay", "crop", "screenshot"]
        path.write_text(json.dumps(config))
        for i in range(2):
            row = json.loads((self.folder / f"{i:04}-screenshot.json").read_text())
            for mode in config["modes"]:
                row["mode"] = mode
                row["steps"][0].update(kind="full", png_bytes=123, equal_pixels=1,
                                       event_bytes=42, usage={"input_tokens": 25})
                (self.folder / f"{i:04}-{mode}.json").write_text(json.dumps(row))
        text = io.StringIO()
        with contextlib.redirect_stdout(text):
            report(self.folder)
        self.assertIn("Exact frames 2/2", text.getvalue())
        for i in range(2):
            path = self.folder / f"{i:04}-replay.json"
            row = json.loads(path.read_text())
            step = row["steps"][0]
            del step["equal_pixels"]
            step.update(capture=[10, 10, 30, 30] if i else None, viewport_pixels=1000)
            path.write_text(json.dumps(row))
        text = io.StringIO()
        with contextlib.redirect_stdout(text):
            report(self.folder)
        self.assertIn("400/2,000 pixels (20.0%). Skipped 1/2", text.getvalue())
        (self.folder / "0000-crop.json").unlink()
        with self.assertRaisesRegex(ValueError, "Incomplete"):
            load(self.folder)
