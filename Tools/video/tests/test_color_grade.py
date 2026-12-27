"""Colour grading of videos: same result as on images, audio and timing kept."""
import subprocess

import pytest
from PIL import Image, ImageChops, ImageStat

from utils.color_grading import InvalidGrade, color_grade
from video_processor import probe, process_video


def frame_at(path, t, tmp_path):
    out = str(tmp_path / "frame.png")
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-ss", str(t), "-i", path,
                    "-frames:v", "1", out], check=True)
    return Image.open(out).convert("RGB")


def grade(**params):
    return {"procedure": "color_grade", "params": params}


def test_video_frames_match_the_image_tool(sample_video, tmp_path):
    out = str(tmp_path / "out.mp4")
    info = process_video(sample_video, out, [grade(look="sepia", intensity=80, gamma=1.2)])
    for t in (0, 2, 3.8):
        expected = color_grade(frame_at(sample_video, t, tmp_path),
                               look="sepia", intensity=80, gamma=1.2)
        diff = ImageStat.Stat(ImageChops.difference(frame_at(out, t, tmp_path), expected)).mean
        assert max(diff) < 6  # H.264 is lossy
    source = probe(sample_video)
    assert info["has_audio"] and info["fps"] == source["fps"]
    assert info["duration"] == pytest.approx(source["duration"], abs=0.1)
    assert info["frames"] == 100


def test_grade_follows_pipeline_order(sample_video, tmp_path):
    out = str(tmp_path / "out.mp4")
    border = {"procedure": "border", "params": {"borderWidth": 20, "r": 255, "g": 0, "b": 0}}
    process_video(sample_video, out, [border, grade(look="bw")], preview=True)
    r, g, b = frame_at(out, 0, tmp_path).getpixel((8, 8))
    assert max(r, g, b) - min(r, g, b) < 6  # the red border was graded too


@pytest.mark.parametrize("params", [{"look": "custom", "lutPath": "/nope.cube"}, {"look": "vhs"}])
def test_invalid_grade_fails_before_decoding(sample_video, tmp_path, monkeypatch, params):
    monkeypatch.setattr(subprocess, "Popen", lambda *a, **k: pytest.fail("ffmpeg was started"))
    out = tmp_path / "out.mp4"
    with pytest.raises(InvalidGrade):
        process_video(sample_video, str(out), [grade(**params)])
    assert not out.exists()
