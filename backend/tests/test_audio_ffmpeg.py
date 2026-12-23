from __future__ import annotations

import asyncio
import json
import zipfile
from pathlib import Path

import pytest

from app.audio import align_h3_frames, audio_duration, build_scene_zip, concat_takes_ffmpeg, frame_count, probe_video
from app.library import save_take


async def _run_ffmpeg(*args: str) -> None:
    proc = await asyncio.create_subprocess_exec(
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error", *args,
        stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
    )
    _, stderr = await proc.communicate()
    assert proc.returncode == 0, stderr.decode(errors="replace")


@pytest.mark.asyncio
async def test_audio_duration_and_frame_calculation(tmp_path: Path):
    wav = tmp_path / "fala.wav"
    await _run_ffmpeg("-f", "lavfi", "-i", "sine=frequency=440:duration=3.2", str(wav))
    duration = await audio_duration(wav)
    assert 3.1 <= duration <= 3.3

    calc = frame_count(3.2, 24.0, 1.5, 243)
    assert calc["frames_brutos"] == round(24 * 4.7) + 1 == 114
    assert calc["total_frames"] == align_h3_frames(114)
    assert (calc["total_frames"] - 5) % 17 == 0


def test_frame_count_respects_max_frames():
    with pytest.raises(ValueError, match="limite seguro"):
        frame_count(10.0, 24.0, 2.0, 243)


@pytest.mark.asyncio
async def test_concat_takes_with_and_without_audio(isolated_storage: dict, tmp_path: Path):
    v1 = tmp_path / "take1.mp4"
    v2 = tmp_path / "take2_silent.mp4"
    out = tmp_path / "cena_completa.mp4"

    await _run_ffmpeg(
        "-f", "lavfi", "-i", "color=c=blue:s=320x180:d=1.0:r=24",
        "-f", "lavfi", "-i", "sine=frequency=440:duration=1.0",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest", str(v1),
    )
    await _run_ffmpeg(
        "-f", "lavfi", "-i", "color=c=red:s=320x180:d=1.0:r=24",
        "-c:v", "libx264", "-pix_fmt", "yuv420p", str(v2),
    )

    await concat_takes_ffmpeg([v1, v2], out, width=320, height=180, fps=24)
    info = await probe_video(out)
    assert info["has_audio"] is True
    assert info["pix_fmt"] == "yuv420p"
    assert 1.8 <= info["duration_s"] <= 2.3

    rec1 = save_take(1, 1, v1, {"workflow": "i2v", "seed": 11})
    rec2 = save_take(1, 1, v2, {"workflow": "i2v", "seed": 22})
    scene_dir = isolated_storage["storage_root"] / "Capítulos" / "Cap_01" / "Cena_01"
    assert (scene_dir / "Take_01.mp4").is_file()
    assert (scene_dir / "Take_01.json").is_file()
    assert rec1["take"] == 1 and rec2["take"] == 2
    sidecar = json.loads((scene_dir / "Take_01.json").read_text(encoding="utf-8"))
    assert sidecar["seed"] == 11

    zip_path = scene_dir / "Cena_01.zip"
    build_scene_zip(scene_dir, zip_path)
    with zipfile.ZipFile(zip_path) as zf:
        names = set(zf.namelist())
    assert {"Take_01.mp4", "Take_01.json", "Take_02.mp4", "Take_02.json"}.issubset(names)
