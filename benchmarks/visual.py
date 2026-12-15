"""Feed the model only replay pixels, or crop a live screenshot as an ablation."""
import base64
import io
import json
import os
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import unquote, urlsplit
import numpy as np

from browsergym.core.observation import extract_screenshot
from PIL import Image, ImageChops

PATCH = """The first image is the full viewport. A patch replaces ONLY its stated rectangle.
Keep the rest of the last view. Always return absolute viewport coordinates. For a point
inside a patch, add its left and top offsets to local image coordinates."""


@contextmanager
def serve():
    """Give CSSOM access to pinned MiniWoB stylesheets under the same origin."""
    original = os.environ["MINIWOB_URL"]
    root = Path(unquote(urlsplit(original).path)).parent.resolve()

    class Handler(SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass

    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Handler, directory=root)) as http:
        thread = Thread(target=http.serve_forever, daemon=True)
        thread.start()
        os.environ["MINIWOB_URL"] = f"http://127.0.0.1:{http.server_port}/miniwob/"
        try:
            yield root
        finally:
            os.environ["MINIWOB_URL"] = original
            http.shutdown()
            thread.join()


class Mirror:
    def __init__(self, source, bundle, root):
        self.context = source.context.browser.new_context(
            viewport=source.viewport_size, service_workers="block", offline=True)
        # No external traffic or cookie sharing. CSS icons in the pinned fixtures
        # can be fetched from disk, even when they are not DOM <img> elements.
        origin = urlsplit(source.url).netloc

        def asset(route):
            url = urlsplit(route.request.url)
            path = (root / unquote(url.path).lstrip("/")).resolve()
            if (url.netloc == origin and path.is_relative_to(root) and path.is_file()
                    and route.request.resource_type in ("image", "font")):
                route.fulfill(path=path)
            else:
                route.abort()
        self.context.route("**/*", asset)
        self.page = self.context.new_page()
        self.page._bgym_scale_factor = getattr(source, "_bgym_scale_factor", 1.0)
        self.recorder = source.evaluate_handle(f"(() => {{\n{bundle}\nreturn AXLoopStream.capture() }})()")
        self.render = self.page.evaluate_handle(f"(() => {{\n{bundle}\nreturn {{apply: AXLoopStream.renderer()}} }})()")

    def frame(self, reference):
        batch = self.recorder.evaluate("o => o.drain()")
        events = batch["events"]
        self.render.evaluate("(o, events) => o.apply(events)", events)
        image = Image.fromarray(extract_screenshot(self.page))
        if image.size != reference.size:
            raise ValueError("Replay dimensions differ from the live viewport")
        diff = np.abs(np.asarray(image, dtype=np.int16) - np.asarray(reference, dtype=np.int16))
        return image, dict(equal_pixels=float(np.mean(np.all(diff == 0, axis=2))),
                           mean_channel_error=float(diff.mean()), snapshots=batch["snapshots"], events=len(events),
                           event_bytes=len(json.dumps(events, separators=(",", ":")).encode()))

    def close(self):
        try:
            self.recorder.evaluate("o => o.stop()")
        finally:
            self.context.close()


def rectangle(previous, current, turn):
    """Return a lossless update in viewport pixel coordinates, or None for no change."""
    w, h = current.size
    full = (0, 0, w, h)
    if previous is None or previous.size != current.size or turn % 5 == 0:
        return full
    box = ImageChops.difference(previous, current).getbbox()
    if not box:
        return None
    x, y, right, bottom = box
    x, y = max(x - 16, 0), max(y - 16, 0)
    right, bottom = min(right + 16, w), min(bottom + 16, h)
    if (right - x) * (bottom - y) >= .7 * w * h:
        return full
    return (x, y, right, bottom)


def image_input(content, image, previous, turn):
    w, h = image.size
    box = rectangle(previous, image, turn)
    if box is None:
        content[0]["text"] += "\nNo pixel changes."
        return dict(kind="unchanged", pixels=0, png_bytes=0)
    x, y, right, bottom = box
    data = io.BytesIO()
    image.crop(box).save(data, format="PNG")
    if box == (0, 0, w, h):
        kind, caption = "full", f"Image: {w} x {h}."
    else:
        kind = "patch"
        caption = f"Patch left={x} top={y} size={right-x}x{bottom-y}. Viewport {w}x{h}."
    content[0]["text"] += "\n" + caption
    content.append({"type": "input_image", "image_url":
                    "data:image/png;base64," + base64.b64encode(data.getvalue()).decode()})
    return dict(kind=kind, box=box, pixels=(right-x)*(bottom-y), png_bytes=data.tell())
