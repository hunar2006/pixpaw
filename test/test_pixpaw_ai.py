"""Tests for ai/pixpaw_ai.py with the mock backend (no model, no network).

    pip install numpy pillow pytest
    pytest test
"""
import json
import os
import subprocess
import sys

import numpy as np
import pytest
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SCRIPT = os.path.join(ROOT, "ai", "pixpaw_ai.py")
sys.path.insert(0, os.path.join(ROOT, "ai"))
import pixpaw_ai as px  # noqa: E402


@pytest.fixture
def photo(tmp_path):
    """An orange cat shape on a transparent background, drawn in code."""
    y, x = np.mgrid[0:260, 0:320]
    img = np.zeros((260, 320, 4), np.uint8)
    body = ((x - 160) / 90) ** 2 + ((y - 170) / 60) ** 2 < 1
    head = ((x - 200) / 50) ** 2 + ((y - 100) / 45) ** 2 < 1
    ears = (y > 45) & (y < 75) & ((abs(x - 175) < (y - 45) / 2) | (abs(x - 225) < (y - 45) / 2))
    belly = ((x - 160) / 50) ** 2 + ((y - 185) / 30) ** 2 < 1
    eyes = ((x - 190) ** 2 + (y - 95) ** 2 < 36) | ((x - 215) ** 2 + (y - 95) ** 2 < 36)
    for mask, rgb in [(body | head, (240, 150, 60)), (ears, (120, 70, 30)), (belly, (255, 240, 220)), (eyes, (20, 20, 30))]:
        img[mask] = (*rgb, 255)
    path = tmp_path / "cat.png"
    Image.fromarray(img, "RGBA").save(path)
    return str(path)


def run(*args):
    r = subprocess.run([sys.executable, SCRIPT, *args, "--backend", "mock", "--seed", "7"], capture_output=True, text=True)
    assert r.returncode == 0, r.stdout + r.stderr
    return r.stdout


def check_pack(out, cell):
    manifest = json.loads((out / "manifest.json").read_text())
    sheet = Image.open(out / "sheet.png")
    assert manifest["cell"] == cell
    assert sheet.size == (6 * cell, len(px.ROWS) * cell)
    assert list(manifest["animations"]) == [r["name"] for r in px.ROWS]
    alpha = np.array(sheet)[..., 3]
    for i, row in enumerate(px.ROWS):
        a = manifest["animations"][row["name"]]
        assert a == {"row": i, "frames": row["frames"], "fps": row["fps"]}
        for f in range(row["frames"]):
            assert alpha[i * cell:(i + 1) * cell, f * cell:(f + 1) * cell].any(), f"{row['name']} frame {f} is empty"
    return manifest


@pytest.mark.parametrize("quality,cell", [("standard", 64), ("high", 96)])
def test_mock_run_makes_a_valid_pack(tmp_path, photo, quality, cell):
    out = tmp_path / "pet"
    log = run(photo, str(out), "--species", "cat", "--quality", quality, "--details", "orange, white belly")
    manifest = check_pack(out, cell)
    assert manifest["name"] == "cat"
    assert quality in manifest["generator"]
    assert f"PROGRESS {len(px.ROWS) + 1}/{len(px.ROWS) + 1}" in log


def test_candidates_saves_base_drawings_and_stops(tmp_path, photo):
    out = tmp_path / "pet"
    run(photo, str(out), "--candidates", "3")
    assert sorted(os.listdir(out)) == ["base_candidate_1.png", "base_candidate_2.png", "base_candidate_3.png"]
    out2 = tmp_path / "pet2"
    run(photo, str(out2), "--base", str(out / "base_candidate_2.png"), "--name", "Picked")
    assert check_pack(out2, 96)["name"] == "Picked"  # high is the default quality


def test_prompts_carry_details_and_leg_wording():
    walk = next(r for r in px.ROWS if r["name"] == "walk")
    p = px.prompt_row("cat", "red scarf", walk, walk["describe"])
    assert "red scarf" in p and "{" not in p
    assert "red scarf" in px.prompt_base("cat", "red scarf")
    assert "red scarf" not in px.prompt_base("cat") and "{" not in px.prompt_base("cat")
    assert px.leg_wording(walk["describe"], "cat") == walk["describe"]
    person = px.leg_wording(walk["describe"], "person")
    assert all(old not in person for old, _ in px.DATA["legWording"])


def grid(row, skip=-1):
    cw = ch = 160
    img = np.zeros((row["rows"] * ch, row["cols"] * cw, 3), np.uint8)
    img[:] = (255, 0, 255)
    for i in range(row["frames"]):
        if i != skip:
            x, y = (i % row["cols"]) * cw + 48, (i // row["cols"]) * ch + 40
            img[y:y + 80, x:x + 60] = (240, 150, 60)
    return Image.fromarray(img)


def test_slice_row_cuts_one_frame_per_cell():
    walk = next(r for r in px.ROWS if r["name"] == "walk")
    frames = px.slice_row(grid(walk), walk)
    assert len(frames) == walk["frames"]
    assert all(f.shape[:2] == (80, 60) for f in frames)


def test_slice_row_rejects_an_empty_cell():
    walk = next(r for r in px.ROWS if r["name"] == "walk")
    with pytest.raises(px.RowError, match="frame 3 is empty"):
        px.slice_row(grid(walk, skip=2), walk)


def test_lock_palette_snaps_to_the_palette():
    img = np.array([[[250, 10, 10, 255], [10, 240, 10, 255], [20, 20, 20, 0]]], np.uint8)
    pal = np.array([[255, 0, 0], [0, 255, 0]], np.float32)
    out, err = px.lock_palette(img, pal)
    assert out[0, 0].tolist() == [255, 0, 0, 255]
    assert out[0, 1].tolist() == [0, 255, 0, 255]
    assert out[0, 2].tolist() == [20, 20, 20, 0]
    assert err == pytest.approx((np.hypot(5, np.hypot(10, 10)) + np.hypot(10, np.hypot(15, 10))) / 2)


def test_rows_json_matches_js_quality_levels():
    with open(os.path.join(ROOT, "ai", "rows.json"), encoding="utf-8") as f:
        data = json.load(f)
    assert px.QUALITY == data["quality"]
    assert data["quality"]["high"]["cell"] == 96 and data["quality"]["high"]["candidates"] == 4
