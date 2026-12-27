"""Colour grading shared by the image tool and the video worker.

A grade is an optional gamma correction followed by a look: one of the built-in
looks or a custom 3D LUT (.cube). Every look, built-in or not, is compiled into
a PIL Color3DLUT once and then applied to each picture, so an image and every
frame of a video go through exactly the same code.

Adapted from PL3-G7/UC-VID-005 (Phase 1). The .cube rules follow its cube.py;
the ffmpeg filters it used were rewritten as LUTs.
"""
import math
from functools import lru_cache

from PIL import Image, ImageFilter

MIN_GRID, MAX_GRID = 2, 65
MIN_GAMMA, MAX_GAMMA = 0.1, 3.0
# Real-world LUTs overshoot slightly; anything further is a wrong scale (e.g. 0-255)
VALUE_TOLERANCE = 0.1
BUILTIN_GRID = 33

NO_LOOK = "none"
CUSTOM_LOOK = "custom"


class InvalidGrade(ValueError):
    """Grade parameters or .cube file that cannot be applied."""


def _luma(r, g, b):
    return 0.299 * r + 0.587 * g + 0.114 * b


def _bw(r, g, b):
    y = _luma(r, g, b)
    return y, y, y


def _sepia(r, g, b):
    return (0.393 * r + 0.769 * g + 0.189 * b,
            0.349 * r + 0.686 * g + 0.168 * b,
            0.272 * r + 0.534 * g + 0.131 * b)


def _contrast_saturation(r, g, b, contrast, saturation):
    y = _luma(r, g, b)
    base = (y - 0.5) * contrast + 0.5
    return tuple(base + (v - y) * saturation for v in (r, g, b))


def _high_contrast(r, g, b):
    return _contrast_saturation(r, g, b, 1.6, 1.15)


def _cinematic(r, g, b):
    """Teal shadows and orange highlights over a slightly muted picture."""
    y = _luma(r, g, b)
    shadow, light = (1 - y) ** 2, y ** 2
    r, g, b = _contrast_saturation(r, g, b, 1.1, 0.85)
    return r - 0.05 * shadow + 0.08 * light, g, b + 0.08 * shadow - 0.06 * light


LOOKS = {
    "sepia": _sepia,
    "bw": _bw,
    "high_contrast": _high_contrast,
    "cinematic": _cinematic,
}


def _number(params, name, default, low, high):
    value = params.get(name, default)
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not low <= value <= high:
        raise InvalidGrade(f"Colour grade {name} must be a number between {low} and {high}")
    return float(value)


def parse_cube(text: str) -> tuple:
    """Parses a 3D .cube file into (grid size, flat list of RGB values)."""
    size, values = None, []
    for number, raw in enumerate(text.lstrip("\ufeff").splitlines(), start=1):
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        parts = line.split()
        key = parts[0].upper()
        if key == "TITLE":
            continue
        if key == "LUT_1D_SIZE":
            raise InvalidGrade("1D LUTs are not supported: a 3D LUT is required")
        if key == "LUT_3D_SIZE":
            if size is not None or len(parts) != 2 or not parts[1].isdecimal():
                raise InvalidGrade(f"Line {number}: invalid LUT_3D_SIZE")
            size = int(parts[1])
            if not MIN_GRID <= size <= MAX_GRID:
                raise InvalidGrade(f"LUT grid size must be between {MIN_GRID} and {MAX_GRID}")
            continue
        try:
            numbers = [float(p) for p in (parts[1:] if key[0].isalpha() else parts)]
        except ValueError:
            raise InvalidGrade(f"Line {number}: unexpected content")
        if key in ("DOMAIN_MIN", "DOMAIN_MAX", "LUT_3D_INPUT_RANGE"):
            expected = {"DOMAIN_MIN": [0.0] * 3, "DOMAIN_MAX": [1.0] * 3}.get(key, [0.0, 1.0])
            if numbers != expected:
                raise InvalidGrade(f"Line {number}: only the 0 to 1 input range is supported")
            continue
        if key[0].isalpha() or len(numbers) != 3:
            raise InvalidGrade(f"Line {number}: expected three numbers")
        if size is None:
            raise InvalidGrade("LUT_3D_SIZE must come before the data")
        if len(values) >= 3 * size ** 3:
            raise InvalidGrade(f"The LUT has more than {size ** 3} entries")
        if not all(-VALUE_TOLERANCE <= n <= 1 + VALUE_TOLERANCE for n in numbers):
            raise InvalidGrade(f"Line {number}: values must be between 0 and 1")
        values.extend(min(1.0, max(0.0, n)) for n in numbers)
    if size is None:
        raise InvalidGrade("LUT_3D_SIZE is missing")
    if len(values) != 3 * size ** 3:
        raise InvalidGrade(f"The LUT has {len(values) // 3} entries, expected {size ** 3}")
    return size, values


def _load_cube(path):
    try:
        with open(path, encoding="utf-8") as fh:
            return parse_cube(fh.read())
    except (OSError, UnicodeDecodeError) as e:
        raise InvalidGrade("The LUT file is missing or unreadable") from e


@lru_cache(maxsize=16)
def _compile(look, intensity, gamma, lut_path):
    """(gamma lookup table or None, Color3DLUT or None) for one grade."""
    curve = None
    if not math.isclose(gamma, 1.0):
        curve = [round(255 * (i / 255) ** (1 / gamma)) for i in range(256)] * 3

    if look == NO_LOOK or intensity == 0:
        return curve, None

    if look == CUSTOM_LOOK:
        size, target = _load_cube(lut_path)
    else:
        size, target = BUILTIN_GRID, None

    step = 1 / (size - 1)
    table, i = [], 0
    for b in range(size):
        for g in range(size):
            for r in range(size):
                source = (r * step, g * step, b * step)
                out = target[i:i + 3] if target else LOOKS[look](*source)
                i += 3
                # Blending the table with the identity is the same as blending the
                # graded picture with the original, as long as it is clipped first
                table.extend(s + (min(1.0, max(0.0, o)) - s) * intensity
                             for s, o in zip(source, out))
    return curve, ImageFilter.Color3DLUT(size, table)


def prepare(params: dict) -> tuple:
    """Validates the parameters and compiles the grade. Raises InvalidGrade."""
    look = params.get("look", NO_LOOK)
    if look not in {NO_LOOK, CUSTOM_LOOK, *LOOKS}:
        raise InvalidGrade(f"Unknown colour look '{look}'")
    intensity = _number(params, "intensity", 100, 0, 100) / 100
    gamma = _number(params, "gamma", 1, MIN_GAMMA, MAX_GAMMA)
    lut_path = params.get("lutPath")
    if look == CUSTOM_LOOK and not lut_path:
        raise InvalidGrade("The custom look requires a LUT file")
    return _compile(look, intensity, gamma, lut_path if look == CUSTOM_LOOK else None)


def color_grade(img: Image.Image, **params) -> Image.Image:
    """Applies a grade to one picture. Transparency is kept."""
    curve, lut = prepare(params)
    alpha = None
    if img.mode in ("RGBA", "LA", "PA") or "transparency" in img.info:
        img = img.convert("RGBA")
        alpha = img.getchannel("A")
    img = img.convert("RGB")
    if curve:
        img = img.point(curve)
    if lut:
        img = img.filter(lut)
    if alpha:
        img.putalpha(alpha)
    return img
