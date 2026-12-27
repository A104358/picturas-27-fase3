"""Tests for the colour grading core and its image microservice."""
import json
import os
import sys

import pytest
from PIL import Image, ImageChops

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
sys.path[:0] = [os.path.join(ROOT, "color_grade"), ROOT]

from color_grade import ColorGrade  # noqa: E402
from utils.color_grading import InvalidGrade, color_grade, parse_cube  # noqa: E402
from utils.tool_msg import ToolMSG  # noqa: E402


def cube(size=2, transform=lambda r, g, b: (r, g, b), header=""):
    n = size - 1
    rows = [" ".join(f"{v:.6f}" for v in transform(r / n, g / n, b / n))
            for b in range(size) for g in range(size) for r in range(size)]
    return f'TITLE "test"\n# comment\n{header}LUT_3D_SIZE {size}\n' + "\n".join(rows) + "\n"


def write_cube(path, *args, **kwargs):
    path.write_text(cube(*args, **kwargs))
    return str(path)


@pytest.fixture
def picture():
    """Every channel varies, so swapped axes or channels are noticed."""
    img = Image.new("RGB", (64, 64))
    img.putdata([(x * 4, y * 4, (x + y) * 2) for y in range(64) for x in range(64)])
    return img


def max_difference(a, b):
    return max(high for _, high in ImageChops.difference(a, b).getextrema())


def test_no_look_and_neutral_gamma_change_nothing(picture):
    assert max_difference(color_grade(picture), picture) == 0


@pytest.mark.parametrize("look,expected", [
    ("bw", (124, 124, 124)),
    ("sepia", (165, 147, 114)),
])
def test_builtin_look_values(look, expected):
    out = color_grade(Image.new("RGB", (1, 1), (200, 100, 50)), look=look)
    assert max(abs(a - b) for a, b in zip(out.getpixel((0, 0)), expected)) <= 1


@pytest.mark.parametrize("look", ["sepia", "bw", "high_contrast", "cinematic"])
def test_intensity_blends_from_the_original_to_the_look(picture, look):
    full = color_grade(picture, look=look)
    assert max_difference(color_grade(picture, look=look, intensity=0), picture) == 0
    assert max_difference(full, picture) > 10
    half = color_grade(picture, look=look, intensity=50)
    assert max_difference(half, Image.blend(picture, full, 0.5)) <= 3


def test_gamma_brightens_midtones_and_keeps_black_and_white():
    values = [color_grade(Image.new("RGB", (1, 1), (v,) * 3), gamma=2).getpixel((0, 0))[0]
              for v in (0, 64, 255)]
    assert values == [0, 128, 255]


@pytest.mark.parametrize("size", [2, 17, 33])
def test_identity_lut_keeps_the_picture(tmp_path, picture, size):
    path = write_cube(tmp_path / "id.cube", size)
    assert max_difference(color_grade(picture, look="custom", lutPath=path), picture) <= 1


def test_custom_lut_uses_red_as_the_fastest_axis(tmp_path):
    path = write_cube(tmp_path / "swap.cube", 17, lambda r, g, b: (b, r, g))
    out = color_grade(Image.new("RGB", (1, 1), (200, 100, 50)), look="custom", lutPath=path)
    assert max(abs(a - b) for a, b in zip(out.getpixel((0, 0)), (50, 200, 100))) <= 1


def test_transparency_is_kept():
    img = Image.new("RGBA", (2, 1), (200, 100, 50, 0))
    img.putpixel((1, 0), (200, 100, 50, 128))
    out = color_grade(img, look="bw")
    assert out.mode == "RGBA" and list(out.getchannel("A").tobytes()) == [0, 128]


@pytest.mark.parametrize("mode", ["L", "P", "1", "CMYK"])
def test_other_image_modes_are_accepted(picture, mode):
    assert color_grade(picture.convert(mode), look="sepia").mode == "RGB"


@pytest.mark.parametrize("params", [
    {"look": "vhs"}, {"look": "custom"}, {"intensity": 101}, {"intensity": "50"},
    {"gamma": 0}, {"gamma": float("nan")}, {"gamma": True},
    {"look": "custom", "lutPath": "/does/not/exist.cube"},
])
def test_invalid_parameters_are_rejected(picture, params):
    with pytest.raises(InvalidGrade):
        color_grade(picture, **params)


def test_cube_accepts_common_variations():
    header = "\nDOMAIN_MIN 0 0 0\nDOMAIN_MAX 1.0 1.0 1.0\nLUT_3D_INPUT_RANGE 0.0 1.0\n"
    text = "\ufeff" + cube(header=header).replace("\n", "\r\n")
    assert parse_cube(text)[0] == 2
    # small overshoot is clamped
    size, values = parse_cube(cube(transform=lambda r, g, b: (r * 1.05 - 0.02, g, b)))
    assert min(values) == 0 and max(values) == 1


@pytest.mark.parametrize("text", [
    "", "not a lut", "LUT_1D_SIZE 2\n0 0 0\n1 1 1\n", "LUT_3D_SIZE 66\n", "LUT_3D_SIZE x\n",
    "0 0 0\n" + cube(), cube() + "0 0 0\n", cube().rsplit("\n", 2)[0] + "\n",
    cube(header="DOMAIN_MAX 2 2 2\n"), cube(transform=lambda r, g, b: (r * 255, g, b)),
    cube(transform=lambda r, g, b: (float("nan"), g, b)), cube() + "LUT_3D_SIZE 2\n",
])
def test_malformed_cube_is_rejected(text):
    with pytest.raises(InvalidGrade):
        parse_cube(text)


# Image microservice

class FakeBroker:
    def __init__(self):
        self.sent = []

    def send_rabbit_msg(self, msg, queue):
        self.sent.append((queue, json.loads(msg)))


def run_job(source, target, procedure="color_grade", **params):
    messenger = ToolMSG.__new__(ToolMSG)
    messenger._microservice_name, messenger._proj_queue = "test", "project_queue"
    messenger._rabbit_mq = FakeBroker()
    ColorGrade(messenger).callback(None, None, None, json.dumps({
        "messageId": "request-1", "timestamp": "2027-01-01T00:00:00+00:00", "procedure": procedure,
        "parameters": {"inputImageURI": str(source), "outputImageURI": str(target), **params},
    }).encode())
    (queue, reply), = messenger._rabbit_mq.sent
    assert queue == "project_queue" and reply["correlationId"] == "request-1"
    return reply


def test_microservice_grades_the_image(tmp_path, picture):
    source, target = tmp_path / "in.png", tmp_path / "out.png"
    picture.save(source)
    reply = run_job(source, target, look="bw", intensity=100, gamma=1)
    assert reply["status"] == "success" and reply["output"] == {"type": "image", "imageURI": str(target)}
    assert max_difference(Image.open(target), color_grade(picture, look="bw")) == 0


@pytest.mark.parametrize("change,code", [
    ({"procedure": "border"}, 2200), ({"content": b"not an image"}, 2201), ({"look": "custom"}, 2202),
])
def test_microservice_reports_errors_the_orchestrator_can_match(tmp_path, picture, change, code):
    source, target = tmp_path / "in.png", tmp_path / "out.png"
    picture.save(source)
    if "content" in change:
        source.write_bytes(change.pop("content"))
    reply = run_job(source, target, **change)
    assert reply["status"] == "error" and reply["error"]["code"] == code
    assert reply["error"]["msg"] and not target.exists()
