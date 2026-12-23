from __future__ import annotations

import os
import re
from pathlib import Path
from uuid import uuid4

from .config import get_storage_root


def safe_filename(name: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", Path(name).name).strip("._")
    return cleaned or "arquivo"


def write_atomic(path: Path, content: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(f".{path.name}.{uuid4().hex}.tmp")
    try:
        temporary.write_bytes(content)
        os.replace(temporary, path)
    except Exception:
        temporary.unlink(missing_ok=True)
        raise


def media_dir() -> Path:
    path = get_storage_root() / "media"
    path.mkdir(parents=True, exist_ok=True)
    return path


def save_upload(name: str, content: bytes) -> Path:
    path = media_dir() / safe_filename(name)
    write_atomic(path, content)
    return path
