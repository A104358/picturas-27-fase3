"""Text drawing and the image worker. Needs the fonts of the Dockerfile."""
import datetime
import json
import os
import sys

import pytest
from PIL import Image, ImageChops

HERE = os.path.dirname(__file__)
sys.path[:0] = [os.path.abspath(os.path.join(HERE, "..")), os.path.abspath(os.path.join(HERE, "..", ".."))]

import text_overlay as service  # noqa: E402
from utils.text_overlay import InvalidText, _font_for, prepare, text_overlay, visible  # noqa: E402

GRAY = (120, 120, 120)


def picture(size=(640, 360), color=GRAY, mode="RGB"):
    return Image.new(mode, size, color)


def changed(img, **block):
    """The area a block changes."""
    out = text_overlay(img, [{"text": "Title", **block}])
    assert out.size == img.size
    return ImageChops.difference(out.convert("RGB"), img.convert("RGB")).getbbox()


@pytest.mark.parametrize("vertical", ["top", "middle", "bottom"])
@pytest.mark.parametrize("horizontal", ["left", "center", "right"])
def test_position(vertical, horizontal):
    left, top, right, bottom = changed(picture(), position=f"{vertical}-{horizontal}")
    x, y = (left + right) / 2 / 640, (top + bottom) / 2 / 360
    assert {"left": x < 0.3, "center": 0.45 < x < 0.55, "right": x > 0.7}[horizontal]
    assert {"top": y < 0.2, "middle": 0.4 < y < 0.6, "bottom": y > 0.8}[vertical]


def test_size_follows_the_picture_height():
    heights = [b - t for _, t, _, b in (changed(picture((s * 16, s * 9)), size=10) for s in (40, 80))]
    assert heights[1] / heights[0] == pytest.approx(2, abs=0.15)


def test_color_bold_and_box():
    plain = text_overlay(picture(), [{"text": "HHH", "color": "#ff0000", "size": 20}])
    assert (255, 0, 0) in {c for _, c in plain.getcolors(99999)}
    bold = text_overlay(picture(), [{"text": "HHH", "color": "#ff0000", "size": 20, "bold": True}])
    red = lambda img: sum(n for n, c in img.getcolors(99999) if c == (255, 0, 0))  # noqa: E731
    assert red(bold) > red(plain) * 1.2
    boxed = text_overlay(picture(), [{"text": "HHH", "box": True, "position": "middle-center"}])
    assert max(n for n, c in boxed.getcolors(99999) if c != GRAY) > 500  # the dark box
    assert min(boxed.getpixel((320, 180 - 12))) < 120


def test_long_text_wraps_inside_the_picture():
    for text in ("several words that do not fit in a single line " * 3, "漢字" * 60, "x" * 200):
        left, top, right, bottom = changed(picture(), text=text)
        assert left > 0 and right < 640 and top > 0 and bottom < 360
        assert bottom - top > 40


def test_blocks_in_the_same_position_do_not_overlap():
    first, second = {"text": "First"}, {"text": "Second"}
    both = text_overlay(picture(), [first, second])
    alone = text_overlay(picture(), [second])
    top = ImageChops.difference(both, alone).getbbox()
    assert top[3] <= changed(picture(), text="Second")[1] + 2


@pytest.mark.parametrize("text", ["Ação — “ñ” €", "漢字 かな 한글", "مرحبا שלום", "हिन्दी ไทย", "Привет Ελλάδα", "😀 → ✓"])
def test_any_script_is_drawn(text):
    assert changed(picture(), text=text)
    fonts = {_font_for(c, False) for c in text if not c.isspace()}
    assert all(fonts)


def test_a_character_without_a_font_is_refused_with_its_code():
    with pytest.raises(InvalidText, match=r"U\+E000"):
        text_overlay(picture(), [{"text": "ok \ue000"}])


@pytest.mark.parametrize("mode", ["RGB", "RGBA", "L", "P", "LA"])
def test_modes_and_transparency(mode):
    out = text_overlay(picture(mode="RGB").convert(mode), [{"text": "Title", "box": True}])
    assert out.mode == ("RGBA" if "A" in mode else "RGB")
    clear = text_overlay(Image.new("RGBA", (640, 360), (0, 0, 0, 0)), [{"text": "Title"}])
    assert clear.getpixel((5, 5))[3] == 0 and clear.getchannel("A").getextrema()[1] == 255


def test_no_blocks_leave_the_picture_unchanged():
    img = picture(mode="RGBA", color=(1, 2, 3, 4))
    assert text_overlay(img, []) is img


def test_visible_includes_the_start_and_excludes_the_end():
    blocks = prepare([{"text": "a", "start": 0, "end": 5}, {"text": "b", "start": 3, "end": 8}, {"text": "c", "start": 7}])
    shown = lambda t: "".join(b.text for b in visible(blocks, t))  # noqa: E731
    assert [shown(t) for t in (0, 2.99, 3, 4.99, 5, 7.5, 8, 900)] == ["a", "a", "ab", "ab", "b", "bc", "c", "c"]


@pytest.mark.parametrize("block", [
    None, {}, {"text": " "}, {"text": 5}, {"text": "x" * 501}, {"text": "a", "start": -1}, {"text": "a", "start": "0"},
    {"text": "a", "start": 2, "end": 1}, {"text": "a", "end": float("nan")}, {"text": "a", "position": "x"},
    {"text": "a", "size": 90}, {"text": "a", "color": "red"},
])
def test_invalid_blocks(block):
    with pytest.raises(InvalidText):
        prepare([block])


def test_worker_replies(tmp_path):
    class Replies:
        def __init__(self): self.sent = []
        def send_msg(self, *args, **kwargs): self.sent.append(("ok", args))
        def send_error(self, *args, **kwargs): self.sent.append(("error", args))

    source, target = tmp_path / "in.png", tmp_path / "out.png"
    picture().save(source)
    replies = Replies()
    worker = service.TextOverlay(replies)
    for blocks in ([{"text": "Title"}], [{"text": "Title", "size": 99}]):
        target.unlink(missing_ok=True)
        worker.callback(None, None, None, json.dumps({
            "messageId": "m1", "timestamp": datetime.datetime.now(datetime.timezone.utc).isoformat(),
            "procedure": "text_overlay",
            "parameters": {"inputImageURI": str(source), "outputImageURI": str(target), "blocks": blocks},
        }).encode())
        assert target.exists() == (replies.sent[-1][0] == "ok")
    assert [kind for kind, _ in replies.sent] == ["ok", "error"]
    assert replies.sent[1][1][0] == "m1" and 2302 in replies.sent[1][1]
