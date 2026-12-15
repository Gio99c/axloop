"""Feed the model only replay pixels, or crop a live screenshot as an ablation."""
import base64
import io
import json
import os
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from math import ceil, floor
from pathlib import Path
from threading import Thread
from urllib.parse import unquote, urlsplit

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
    def __init__(self, source, bundle, root=None, assets=None):
        self.scale = getattr(source, "_bgym_scale_factor", 1.0)
        self.image = None
        self.context = source.context.browser.new_context(
            viewport=source.viewport_size, service_workers="block", offline=True)
        # No external traffic or cookie sharing. CSS icons in the pinned fixtures
        # can be fetched from disk, even when they are not DOM <img> elements.
        origin = urlsplit(source.url).netloc

        def asset(route):
            url = urlsplit(route.request.url)
            if root is None:
                saved = assets.get(route.request.url) if assets is not None else None
                if saved and url.netloc == origin and route.request.resource_type in ("image", "font", "stylesheet"):
                    try:
                        route.fulfill(body=saved.body(), content_type=saved.headers["content-type"],
                                      headers={"access-control-allow-origin": "*"})
                        return
                    except Exception:
                        pass  # The source document may have already been discarded.
                route.abort()
                return
            path = (root / unquote(url.path).lstrip("/")).resolve()
            if (url.netloc == origin and path.is_relative_to(root) and path.is_file()
                    and route.request.resource_type in ("image", "font")):
                route.fulfill(path=path)
            else:
                route.abort()
        self.context.route("**/*", asset)
        self.page = self.context.new_page()
        self.cdp = self.context.new_cdp_session(self.page)
        # BrowserGym sets device metrics on the same CDP session as capture.
        # Keep this dedicated mirror session at that scale for the entire trace.
        self.cdp.send("Emulation.setDeviceMetricsOverride", dict(
            **source.viewport_size, deviceScaleFactor=self.scale, mobile=False))
        self.recorder = source.evaluate_handle(f"(() => {{\n{bundle}\nreturn AXLoopStream.capture() }})()")
        self.render = self.page.evaluate_handle(f"(() => {{\n{bundle}\nreturn {{apply: AXLoopStream.renderer()}} }})()")

    def capture(self, box):
        x, y, right, bottom = box
        clip = dict(x=x / self.scale, y=y / self.scale, width=(right-x) / self.scale,
                    height=(bottom-y) / self.scale, scale=1)
        result = self.cdp.send("Page.captureScreenshot", dict(format="png", clip=clip))
        with Image.open(io.BytesIO(base64.b64decode(result["data"]))) as png:
            if png.size != (right-x, bottom-y):
                raise ValueError(f"Unexpected replay capture size {png.size} for {box}")
            return png.convert("RGB")

    def observe(self, content, size, turn):
        batch = self.recorder.evaluate("o => o.drain()")
        events = batch["events"]
        refresh = self.image is None or self.image.size != size or turn % 5 == 0
        plan = self.render.evaluate("(o, args) => o.apply(...args)", [events, refresh])
        capture = box = None
        if plan["kind"] == "full":
            box = capture = (0, 0, *size)
            self.image = self.capture(capture)
        elif plan["kind"] == "clip":
            capture = scaled_box(plan["clip"], self.scale, size)
            tile = self.capture(capture)
            local = rectangle(self.image.crop(capture), tile, turn)
            if local:
                x, y = capture[:2]
                box = (local[0]+x, local[1]+y, local[2]+x, local[3]+y)
                self.image.paste(tile, capture)
        return dict(**append_image(content, self.image, box), capture=capture,
                    viewport_pixels=size[0]*size[1], snapshots=batch["snapshots"], events=len(events),
                    event_bytes=len(json.dumps(events, separators=(",", ":")).encode()))

    def close(self):
        try:
            self.recorder.evaluate("o => o.stop()")
        finally:
            self.context.close()


def scaled_box(clip, scale, size):
    # Round outwards to integral CSS *and* device pixels for MiniWoB's 1.5x scale.
    step = 2 if scale == 1.5 else 1
    x, y = clip["x"], clip["y"]
    left = floor(x / step) * step
    top = floor(y / step) * step
    right = ceil((x + clip["width"]) / step) * step
    bottom = ceil((y + clip["height"]) / step) * step
    return (int(left * scale), int(top * scale),
            min(size[0], int(right * scale)), min(size[1], int(bottom * scale)))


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
    return append_image(content, image, rectangle(previous, image, turn))


def append_image(content, image, box):
    w, h = image.size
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
