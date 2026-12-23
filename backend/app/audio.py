from __future__ import annotations

import asyncio
from pathlib import Path

from mutagen import File as MutagenFile


async def audio_duration(path: Path) -> float:
    """Duração por ffprobe, com fallback para mutagen."""
    if not path.is_file() or path.stat().st_size == 0:
        raise ValueError("O arquivo de áudio não existe ou está vazio.")
    try:
        proc = await asyncio.create_subprocess_exec(
            "ffprobe", "-v", "error", "-show_entries", "format=duration",
            "-of", "default=noprint_wrappers=1:nokey=1", str(path),
            stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE,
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
        value = float(media.info.length) if media and media.info else 0
        if value > 0:
            return value
    except Exception:
        pass
    raise ValueError("Não foi possível ler a duração do áudio. Verifique o arquivo e a instalação do ffprobe.")


def frame_count(duration_s: float, fps: float, breathing_room_s: float, max_frames: int) -> dict[str, float | int]:
    if duration_s <= 0 or fps <= 0 or breathing_room_s < 0:
        raise ValueError("Duração e FPS devem ser positivos; a margem não pode ser negativa.")
    total_s = duration_s + breathing_room_s
    requested_frames = round(fps * total_s) + 1
    if requested_frames > max_frames:
        raise ValueError(f"O cálculo resultou em {requested_frames} frames, acima do limite configurado de {max_frames}. Reduza a duração ou a margem.")
    frames = align_h3_frames(requested_frames)
    return {"duracao_audio_s": duration_s, "margem_respiro_s": breathing_room_s,
            "segundos_totais": total_s, "fps": fps, "total_frames": frames}


def align_h3_frames(frames: int) -> int:
    """Arredonda para cima ao grid de frames MiniMax H3: 17k + 5."""
    if frames < 1:
        raise ValueError("A contagem de frames deve ser positiva.")
    return 5 + 17 * max(0, (frames - 5 + 16) // 17)
