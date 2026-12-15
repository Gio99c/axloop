"""Offline geometry check. Run using uv with the runner's installed Python packages."""
import base64
import io
from PIL import Image, ImageChops
from visual import image_input, scaled_box

original = Image.new("RGB", (480, 300), "white")
next_frame = original.copy()
next_frame.paste("#173d36", (260, 147, 311, 171))
for turn, previous, current, expected in [
    (0, None, original, "full"), (1, original, next_frame, "patch"),
    (2, next_frame, next_frame, "unchanged"), (5, next_frame, next_frame, "full")
]:
    parts = [{"text": "Task"}]
    meta = image_input(parts, current, previous, turn)
    assert meta["kind"] == expected
    if expected == "unchanged":
        assert len(parts) == 1
        continue
    update = Image.open(io.BytesIO(base64.b64decode(parts[1]["image_url"].split(",")[1])))
    result = previous.copy() if previous else Image.new("RGB", current.size)
    result.paste(update, meta["box"])
    assert ImageChops.difference(result, current).getbbox() is None
    if expected == "patch":
        assert meta["box"] == (244, 131, 327, 187)
print("Recomposed images match for full, patch, unchanged and refresh.")

assert scaled_box(dict(x=5, y=11, width=24, height=13), 1.5, (498, 321)) == (6, 15, 45, 36)
assert scaled_box(dict(x=327, y=211, width=5, height=3), 1.5, (498, 321)) == (489, 315, 498, 321)
