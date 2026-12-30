"""Text in the video worker: timing, order and previews."""
import subprocess

import pytest
from PIL import Image, ImageChops, ImageStat

from utils.text_overlay import InvalidText, text_overlay
from video_processor import probe, process_video


def text(*blocks):
    return {"procedure": "text_overlay", "params": {"blocks": list(blocks)}}


def block(start=0, end=None, position="top-center", **style):
    return {"text": "HHHH", "start": start, "end": end, "position": position, "size": 20, "box": True, **style}


@pytest.fixture
def plain_video(tmp_path):
    """8 s of plain gray, with audio: any change is text."""
    path = str(tmp_path / "plain.mp4")
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", "color=gray:s=320x240:r=25:d=8",
                    "-f", "lavfi", "-i", "sine=d=8", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac",
                    "-shortest", path], check=True)
    return path


def frames(path):
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", path, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
                         check=True, capture_output=True).stdout
    size = 320 * 240 * 3
    return [Image.frombytes("RGB", (320, 240), raw[i:i + size]) for i in range(0, len(raw), size)]


def shown(path, half="top"):
    """[first, last] frame with text in one half of the picture."""
    area = (0, 0, 320, 120) if half == "top" else (0, 120, 320, 240)
    with_text = [i for i, f in enumerate(frames(path)) if ImageStat.Stat(f.crop(area).convert("L")).stddev[0] > 5]
    assert with_text == list(range(with_text[0], with_text[-1] + 1)) if with_text else True
    return [with_text[0], with_text[-1]] if with_text else None


def test_blocks_appear_in_their_time_and_may_overlap(plain_video, tmp_path):
    out = str(tmp_path / "out.mp4")
    info = process_video(plain_video, out, [text(block(1, 5), block(3, None, "bottom-center"))])
    assert shown(out) == [25, 124]  # 1 s to 5 s at 25 fps, without the frame at 5 s
    assert shown(out, "bottom") == [75, 199]
    assert info["frames"] == 200 and info["has_audio"]
    assert info["duration"] == pytest.approx(probe(plain_video)["duration"], abs=0.1)


@pytest.mark.parametrize("before, after, expected", [
    # after the cut, the text counts from the new beginning
    ([{"procedure": "trim", "params": {"start": 2, "end": 8}}], [], [25, 49]),
    # before the cut, it stays with the picture it was placed on
    ([], [{"procedure": "trim", "params": {"start": 0.5, "end": 8}}], [13, 37]),
    # after a speed change, in the time of the faster video
    ([{"procedure": "speed", "params": {"factor": 2}}], [], [25, 49]),
    ([], [{"procedure": "speed", "params": {"factor": 0.5}}], [50, 99]),
])
def test_times_follow_the_pipeline_order(plain_video, tmp_path, before, after, expected):
    out = str(tmp_path / "out.mp4")
    process_video(plain_video, out, [*before, text(block(1, 2)), *after])
    first, last = shown(out)
    assert abs(first - expected[0]) <= 1 and abs(last - expected[1]) <= 1


def test_the_text_matches_the_image_tool(plain_video, tmp_path):
    out = str(tmp_path / "out.mp4")
    blocks = [block(color="#ffee00"), block(position="bottom-left", box=False)]
    process_video(plain_video, out, [text(*blocks)], preview=True)
    expected = text_overlay(frames(plain_video)[10], blocks)
    assert max(ImageStat.Stat(ImageChops.difference(frames(out)[10], expected)).mean) < 6  # H.264 is lossy


def test_later_effects_change_the_text(plain_video, tmp_path):
    out = str(tmp_path / "out.mp4")
    bw = {"procedure": "color_grade", "params": {"look": "bw"}}
    process_video(plain_video, out, [text(block(color="#ff0000")), bw], preview=True)
    r, g, b = frames(out)[5].convert("RGB").split()
    assert ImageStat.Stat(ImageChops.difference(r, b)).extrema[0][1] < 12


@pytest.mark.parametrize("start, length, first", [(1, 3, 25), (4, 3, 0), (7, 3, 50)])
def test_the_preview_shows_the_first_text(plain_video, tmp_path, start, length, first):
    out = str(tmp_path / "out.mp4")
    info = process_video(plain_video, out, [text(block(start))], preview=True)
    assert info["duration"] == pytest.approx(length, abs=0.1)
    assert abs(shown(out)[0] - first) <= 1


def test_a_block_beyond_the_end_is_ignored(plain_video, tmp_path):
    out = str(tmp_path / "out.mp4")
    process_video(plain_video, out, [text(block(60))], preview=True)
    assert shown(out) is None


@pytest.mark.parametrize("bad", [{"text": ""}, {"text": "\ue000"}])
def test_invalid_text_fails_before_decoding(plain_video, tmp_path, monkeypatch, bad):
    monkeypatch.setattr(subprocess, "Popen", lambda *a, **k: pytest.fail("ffmpeg was started"))
    out = tmp_path / "out.mp4"
    with pytest.raises(InvalidText):
        process_video(plain_video, str(out), [text(bad)])
    assert not out.exists()
