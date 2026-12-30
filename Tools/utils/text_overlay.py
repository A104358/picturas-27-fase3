"""Text overlay: draws titles and captions on a picture.

Used by the text_overlay image tool and by the video worker, so a block looks
the same on an image and on a video. The caller decides which blocks are
visible at each moment (see `visible`); images show all of them.

Adapted from PL3-G7/UC-VID-004 (Phase 1). The same rules are checked in
projects/utils/textOverlay.js before a pipeline is stored.
"""
import math
import os
import re
from collections import namedtuple
from functools import lru_cache

from PIL import Image, ImageDraw, ImageFont

MAX_BLOCKS = 500
MAX_TEXT = 500
MIN_SIZE, MAX_SIZE = 2, 30  # font size, as a percentage of the picture height
MARGIN = 0.04  # distance to the edges, as a fraction of each side
MAX_WIDTH = 1 - 2 * MARGIN  # lines wrap beyond this fraction of the width
POSITIONS = {f"{v}-{h}" for v in ("top", "middle", "bottom") for h in ("left", "center", "right")}

FONTS_DIR = os.getenv("FONTS_DIR", "/usr/share/fonts")
# In order of preference. The first one has a bold version; the others only
# provide the characters it lacks.
FONTS = ("DejaVuSans.ttf", "NotoSans-Regular.ttf", "NotoSansCJK-Regular.ttc", "Symbola_hint.ttf")
BOLD_FONT = "DejaVuSans-Bold.ttf"
# Joiners and variation selectors: they only change the character before them
JOINERS = "\u200c\u200d\ufe0e\ufe0f"

Block = namedtuple("Block", "text start end position size color bold box")


class InvalidText(Exception):
    """Text parameters that cannot be drawn."""


def _number(value, name, low, high):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not low <= value <= high:
        raise InvalidText(f"Text {name} must be a number between {low} and {high}")
    return value


def prepare(blocks) -> list:
    """Checks the parameters and turns them into `Block`s."""
    if not isinstance(blocks, list) or len(blocks) > MAX_BLOCKS:
        raise InvalidText(f"Text requires a list of at most {MAX_BLOCKS} blocks")
    prepared = []
    for item in blocks:
        if not isinstance(item, dict):
            raise InvalidText("Each text block must be an object")
        text = item.get("text")
        if not isinstance(text, str) or not text.strip() or len(text) > MAX_TEXT:
            raise InvalidText(f"Each text block needs between 1 and {MAX_TEXT} characters")
        for char in text:
            if not char.isspace() and char not in JOINERS:
                _font_for(char, False)  # fails now, not halfway through a video
        start = _number(item.get("start", 0), "start", 0, 86400)
        end = item.get("end")
        end = math.inf if end is None else _number(end, "end", 0, 86400)
        if end <= start:
            raise InvalidText("Text must end after it starts")
        position = item.get("position", "bottom-center")
        if position not in POSITIONS:
            raise InvalidText("Unknown text position")
        color = item.get("color", "#ffffff")
        if not isinstance(color, str) or not re.fullmatch(r"#[0-9a-fA-F]{6}", color):
            raise InvalidText("Text color must be in the #rrggbb format")
        prepared.append(Block(text, start, end, position,
                              _number(item.get("size", 6), "size", MIN_SIZE, MAX_SIZE),
                              color, bool(item.get("bold")), bool(item.get("box"))))
    return prepared


def visible(blocks: list, time: float) -> list:
    """The blocks shown at `time` seconds: from the start, up to but not including the end."""
    return [b for b in blocks if b.start <= time + 1e-6 < b.end]


def draw(img: Image.Image, blocks: list) -> Image.Image:
    """Draws the prepared `blocks`. Transparency of the picture is kept."""
    if not blocks:
        return img
    transparent = img.mode in ("RGBA", "LA", "PA") or "transparency" in img.info
    img = img.convert("RGBA" if transparent else "RGB")
    for layer, corner in _layers(tuple(blocks), img.size):
        if transparent:
            img.alpha_composite(layer, corner)
        else:
            img.paste(layer, corner, layer)
    return img


def text_overlay(img: Image.Image, blocks: list) -> Image.Image:
    """The image tool: every block is drawn, whatever its time."""
    return draw(img, prepare(blocks))


# --- fonts -------------------------------------------------------------------

@lru_cache(maxsize=1)
def _font_files() -> dict:
    return {name: os.path.join(folder, name)
            for folder, _, names in os.walk(FONTS_DIR)
            for name in names if name.endswith((".ttf", ".ttc", ".otf"))}


@lru_cache(maxsize=1)
def _candidates() -> list:
    files = _font_files()
    preferred = [name for name in FONTS if name in files]
    # The remaining Noto fonts cover one script each
    others = sorted(name for name in files
                    if name.startswith("NotoSans") and name.endswith("-Regular.ttf") and name not in FONTS)
    return preferred + others


@lru_cache(maxsize=None)
def _characters(name: str) -> frozenset:
    from fontTools.ttLib import TTFont  # only needed by the services that draw text
    with TTFont(_font_files()[name], fontNumber=0, lazy=True) as font:
        return frozenset(font.getBestCmap() or ())


@lru_cache(maxsize=4096)
def _font_for(char: str, bold: bool) -> str:
    if bold and BOLD_FONT in _font_files() and ord(char) in _characters(BOLD_FONT):
        return BOLD_FONT
    for name in _candidates():
        if ord(char) in _characters(name):
            return name
    raise InvalidText(f"The character '{char}' (U+{ord(char):04X}) cannot be drawn")


@lru_cache(maxsize=64)
def _load(name: str, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(_font_files()[name], size)


def _runs(line: str, bold: bool, size: int) -> list:
    """Splits a line into (text, font) pieces: each character uses a font that has it."""
    runs = []
    for char in line:
        if runs and (char.isspace() or char in JOINERS):
            runs[-1][0] += char
            continue
        name = _font_for(" " if char.isspace() or char in JOINERS else char, bold)
        if runs and runs[-1][1] == name:
            runs[-1][0] += char
        else:
            runs.append([char, name])
    return [(text, _load(name, size)) for text, name in runs]


# --- layout ------------------------------------------------------------------

def _width(line, bold, size):
    return sum(font.getlength(text) for text, font in _runs(line, bold, size))


def _wrap(text, bold, size, limit):
    lines = []
    for paragraph in text.replace("\r\n", "\n").replace("\t", " ").strip("\n").split("\n"):
        line = ""
        for word in re.findall(r"\S+|\s+", paragraph):
            if _width((line + word).rstrip(), bold, size) <= limit:
                line += word
                continue
            if line.strip():
                lines.append(line.rstrip())
                line = ""
            # A word wider than the picture (or text without spaces) breaks anywhere
            for char in word.lstrip() if not line else word:
                if line and _width(line + char, bold, size) > limit:
                    lines.append(line)
                    line = ""
                line += char
        lines.append(line.rstrip())
    return lines


@lru_cache(maxsize=256)
def _render(text, position, size, color, bold, box, picture):
    """One block as a transparent picture with just its text."""
    width, height = picture
    px = max(8, round(height * size / 100))
    pad = round(px * 0.35)
    lines = _wrap(text, bold, px, max(px, width * MAX_WIDTH - 2 * pad))
    rows = [_runs(line, bold, px) for line in lines]
    # The same baseline for the fonts of a line
    ascent = max((f.getmetrics()[0] for row in rows for _, f in row), default=px)
    descent = max((f.getmetrics()[1] for row in rows for _, f in row), default=0)
    widths = [sum(f.getlength(t) for t, f in row) for row in rows]
    layer = Image.new("RGBA", (math.ceil(max(widths)) + 2 * pad, (ascent + descent) * len(rows) + 2 * pad),
                      (0, 0, 0, 150) if box else (0, 0, 0, 0))
    painter = ImageDraw.Draw(layer)
    rgb = tuple(int(color[i:i + 2], 16) for i in (1, 3, 5))
    dark = 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2] < 110
    # Without a box, an outline keeps the text readable over any picture
    outline = 0 if box else max(1, round(px * 0.06))
    align = position.split("-")[1]
    for passes in ("outline", "fill") if outline else ("fill",):
        for i, row in enumerate(rows):
            free = layer.width - 2 * pad - widths[i]
            x = pad + {"left": 0, "center": free / 2, "right": free}[align]
            y = pad + i * (ascent + descent) + ascent
            for run, font in row:
                if passes == "outline":
                    edge = (255, 255, 255) if dark else (0, 0, 0)
                    painter.text((x, y), run, font=font, fill=edge, anchor="ls",
                                 stroke_width=outline, stroke_fill=edge)
                else:
                    painter.text((x, y), run, font=font, fill=rgb, anchor="ls")
                x += font.getlength(run)
    return layer


@lru_cache(maxsize=8)
def _layers(blocks: tuple, picture: tuple) -> list:
    """(layer, corner) of each block. Blocks in the same position are stacked, in order."""
    width, height = picture
    groups = {}
    for b in blocks:
        layer = _render(b.text, b.position, b.size, b.color, b.bold, b.box, picture)
        groups.setdefault(b.position, []).append(layer)
    placed = []
    for position, layers in groups.items():
        vertical, horizontal = position.split("-")
        total = sum(layer.height for layer in layers)
        y = {"top": round(height * MARGIN),
             "middle": (height - total) // 2,
             "bottom": height - round(height * MARGIN) - total}[vertical]
        for layer in layers:
            x = {"left": round(width * MARGIN),
                 "center": (width - layer.width) // 2,
                 "right": width - round(width * MARGIN) - layer.width}[horizontal]
            # Text taller or wider than the picture is cut at the edges
            left, top = max(0, -x), max(0, -y)
            right, bottom = min(layer.width, width - x), min(layer.height, height - y)
            if right > left and bottom > top:
                placed.append((layer.crop((left, top, right, bottom)), (max(0, x), max(0, y))))
            y += layer.height
    return placed
