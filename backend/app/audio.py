from __future__ import annotations

import asyncio
import json
import os
import zipfile
from pathlib import Path
from typing import Any
from uuid import uuid4

from mutagen import File as MutagenFile


async def audio_duration(path: Path) -> float:
    """Lê a duração do áudio por ffprobe, com fallback para mutagen."""
    if not path.is_file() or path.stat().st_size == 0:
        raise ValueError("O arquivo de áudio não existe ou está vazio.")
    try:
        proc = await asyncio.create_subprocess_exec(
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(path),
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        stdout, _ = await asyncio.wait_for(proc.communicate(), timeout=30)
        if proc.returncode == 0:
            value = float(stdout.decode().strip())
            if value > 0:
                return value
    except (FileNotFoundError, ValueError, asyncio.TimeoutError):
        pass
    try:
        media = MutagenFile(path)
        value = float(media.info.length) if media and media.info else 0.0
        if value > 0:
            return value
    except Exception:
        pass
    raise ValueError("Não foi possível ler a duração do áudio. Verifique o arquivo e a instalação do ffprobe.")


def align_h3_frames(frames: int) -> int:
    """Arredonda para cima ao grid de frames MiniMax H3: 17k + 5."""
    if frames < 1:
        raise ValueError("A contagem de frames deve ser positiva.")
    return 5 + 17 * max(0, (frames - 5 + 16) // 17)


def frame_count(duration_s: float, fps: float, breathing_room_s: float, max_frames: int) -> dict[str, float | int]:
    if duration_s <= 0 or fps <= 0 or breathing_room_s < 0:
        raise ValueError("Duração e FPS devem ser positivos; a margem não pode ser negativa.")
    total_s = duration_s + breathing_room_s
    raw_frames = round(fps * total_s) + 1
    aligned_frames = align_h3_frames(raw_frames)
    if raw_frames > max_frames or aligned_frames > max_frames:
        raise ValueError(
            f"O cálculo resultou em {raw_frames} frames (alinhado: {aligned_frames}), "
            f"acima do limite seguro de {max_frames}. Reduza a duração ou a margem de respiro."
        )
    return {
        "duracao_audio_s": round(duration_s, 4),
        "margem_respiro_s": round(breathing_room_s, 4),
        "segundos_totais": round(total_s, 4),
        "fps": fps,
        "frames_brutos": raw_frames,
        "total_frames": aligned_frames,
    }


async def probe_video(path: Path) -> dict[str, Any]:
    """Inspeciona duração, dimensões e presença de trilha de áudio via ffprobe."""
    if not path.is_file() or path.stat().st_size == 0:
        raise ValueError(f"Arquivo de vídeo inválido ou vazio: {path.name}")
    proc = await asyncio.create_subprocess_exec(
        "ffprobe",
        "-v",
        "error",
        "-print_format",
        "json",
        "-show_format",
        "-show_streams",
        str(path),
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    stdout, stderr = await asyncio.wait_for(proc.communicate(), timeout=30)
    if proc.returncode != 0:
        raise ValueError(f"ffprobe falhou em {path.name}: {stderr.decode(errors='replace')[-500:]}")
    info = json.loads(stdout.decode(errors="replace"))
    streams = info.get("streams") or []
    video_stream = next((s for s in streams if s.get("codec_type") == "video"), None)
    audio_stream = next((s for s in streams if s.get("codec_type") == "audio"), None)
    if not video_stream:
        raise ValueError(f"Nenhuma trilha de vídeo encontrada em {path.name}.")
    duration = float((info.get("format") or {}).get("duration") or video_stream.get("duration") or 0.0)
    if duration <= 0:
        raise ValueError(f"Duração inválida no vídeo {path.name}.")
    return {
        "duration_s": duration,
        "width": int(video_stream.get("width") or 0),
        "height": int(video_stream.get("height") or 0),
        "pix_fmt": str(video_stream.get("pix_fmt") or ""),
        "has_audio": audio_stream is not None,
    }


async def concat_takes_ffmpeg(
    video_paths: list[Path],
    output_path: Path,
    width: int = 1280,
    height: int = 720,
    fps: int = 24,
) -> Path:
    """Concatena takes normalizando vídeo (yuv420p, fps constante) e áudio (AAC 48 kHz estéreo)."""
    if not video_paths:
        raise ValueError("Nenhum take fornecido para concatenação.")
    probes = [await probe_video(path) for path in video_paths]

    command: list[str] = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error"]
    filter_parts: list[str] = []
    concat_inputs: list[str] = []
    next_input_index = len(video_paths)

    for path in video_paths:
        command.extend(["-i", str(path)])

    for idx, probe in enumerate(probes):
        filter_parts.append(
            f"[{idx}:v]scale={width}:{height}:force_original_aspect_ratio=decrease,"
            f"pad={width}:{height}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps={fps},format=yuv420p[v{idx}]"
        )
        if probe["has_audio"]:
            filter_parts.append(
                f"[{idx}:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,"
                f"apad=whole_dur={probe['duration_s']:.6f},atrim=0:{probe['duration_s']:.6f},asetpts=PTS-STARTPTS[a{idx}]"
            )
        else:
            command.extend(
                [
                    "-f",
                    "lavfi",
                    "-t",
                    f"{probe['duration_s']:.6f}",
                    "-i",
                    "anullsrc=channel_layout=stereo:sample_rate=48000",
                ]
            )
            filter_parts.append(
                f"[{next_input_index}:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,"
                f"asetpts=PTS-STARTPTS[a{idx}]"
            )
            next_input_index += 1
        concat_inputs.append(f"[v{idx}][a{idx}]")

    filter_parts.append(f"{''.join(concat_inputs)}concat=n={len(video_paths)}:v=1:a=1[outv][outa]")
    filter_complex = ";".join(filter_parts)

    output_path.parent.mkdir(parents=True, exist_ok=True)
    temporary = output_path.with_name(f".{output_path.name}.{uuid4().hex}.tmp.mp4")
    command.extend(
        [
            "-filter_complex",
            filter_complex,
            "-map",
            "[outv]",
            "-map",
            "[outa]",
            "-c:v",
            "libx264",
            "-preset",
            "fast",
            "-crf",
            "20",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-ar",
            "48000",
            "-ac",
            "2",
            "-movflags",
            "+faststart",
            str(temporary),
        ]
    )

    try:
        proc = await asyncio.create_subprocess_exec(
            *command,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        _, stderr = await asyncio.wait_for(proc.communicate(), timeout=600)
        if proc.returncode != 0 or not temporary.is_file():
            temporary.unlink(missing_ok=True)
            raise RuntimeError(f"ffmpeg falhou ao concatenar takes: {stderr.decode(errors='replace')[-1500:]}")
        os.replace(temporary, output_path)
        return output_path
    except FileNotFoundError as exc:
        temporary.unlink(missing_ok=True)
        raise RuntimeError("ffmpeg não está instalado ou não está disponível no PATH.") from exc
    except asyncio.TimeoutError as exc:
        temporary.unlink(missing_ok=True)
        raise RuntimeError("Tempo esgotado ao concatenar takes com ffmpeg.") from exc


def build_scene_zip(scene_dir: Path, zip_path: Path, include_sidecars: bool = True) -> Path:
    """Empacota takes da cena (e opcionalmente sidecars JSON) de forma atômica."""
    if not scene_dir.is_dir():
        raise ValueError("A pasta da cena não foi encontrada.")
    files: list[Path] = sorted(scene_dir.glob("Take_*.mp4"))
    files.extend(sorted(scene_dir.glob("Cena_*_Completa.mp4")))
    if include_sidecars:
        files.extend(sorted(scene_dir.glob("Take_*.json")))
    if not files:
        raise ValueError("Nenhum take encontrado nesta cena para exportar.")

    zip_path.parent.mkdir(parents=True, exist_ok=True)
    temporary = zip_path.with_name(f".{zip_path.name}.{uuid4().hex}.tmp.zip")
    try:
        with zipfile.ZipFile(temporary, mode="w", compression=zipfile.ZIP_DEFLATED) as archive:
            for item in files:
                if item.is_file():
                    archive.write(item, arcname=item.name)
        os.replace(temporary, zip_path)
        return zip_path
    except Exception:
        temporary.unlink(missing_ok=True)
        raise
