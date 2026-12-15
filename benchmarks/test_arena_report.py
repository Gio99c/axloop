"""Offline checks for the matched WebArena pilot and public metric export."""
import contextlib
import io
import json
from pathlib import Path
import tempfile
import unittest

from export import export
from report import VISUAL, load, report


class ArenaReportTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)
        cfg = dict(suite="pilot", effort="low", platform="test", webarena_verified="1.2.3",
                   modes=VISUAL, manifest=[[i, f"site.{i}", 2, 30] for i in range(20)])
        (self.folder / "protocol.json").write_text(json.dumps(cfg))
        for index, task, revision, _ in cfg["manifest"]:
            for mode in VISUAL:
                success = index != 2 or mode != "replay"
                step = dict(model="test", document_reset=True, reply="private reply", kind="full",
                            usage=dict(input_tokens=12), cost=.01, png_bytes=123, observe_s=.1, model_s=1,
                            capture=[0, 0, 10, 10], viewport_pixels=100, event_bytes=13)
                row = dict(index=index, task=task, seed=revision, mode=mode, browser="test",
                           seconds=2, reset_s=.3, success=success, reward=int(success),
                           grade="success" if success else "error", status="terminal",
                           goal="private goal", steps=[step])
                (self.folder / f"{index:04}-{mode}.json").write_text(json.dumps(row))

    def test_summary_survives_private_field_removal(self):
        target = self.folder / "metrics"
        export(self.folder, target)
        self.assertNotIn("private", (target / "0002-replay.json").read_text())
        text = io.StringIO()
        with contextlib.redirect_stdout(text):
            report(target)
        self.assertIn("replay | 19/20", text.getvalue())
        self.assertIn("WebArena-Verified 1.2.3", text.getvalue())
        self.assertIn("Shared wins cover 19 episodes", text.getvalue())
        self.assertIn("error · 1 call", text.getvalue())

    def test_rejects_patch_after_reset(self):
        path = self.folder / "0000-crop.json"
        row = json.loads(path.read_text())
        row["steps"][0]["kind"] = "patch"
        path.write_text(json.dumps(row))
        with self.assertRaisesRegex(ValueError, "Stale image"):
            load(self.folder)
