from __future__ import annotations

import re
from pathlib import Path

from .config import STORAGE_ROOT


def safe_filename(name: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", Path(name).name).strip("._")
    return cleaned or "arquivo"


def media_dir() -> Path:
    path = STORAGE_ROOT / "media"
    path.mkdir(parents=True, exist_ok=True)
    return path


def save_upload(name: str, content: bytes) -> Path:
    path = media_dir() / safe_filename(name)
    path.write_bytes(content)
    return path
