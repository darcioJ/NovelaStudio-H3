from __future__ import annotations

import os
from pathlib import Path

COMFYUI_URL = os.getenv("COMFYUI_URL", "http://127.0.0.1:8188").rstrip("/")
COMFYUI_WS_URL = os.getenv("COMFYUI_WS_URL", "ws://127.0.0.1:8188").rstrip("/")
COMFYUI_INPUT_DIR = Path(os.getenv("COMFYUI_INPUT_DIR", "/content/ComfyUI/input")).expanduser()
COMFYUI_TIMEOUT_S = float(os.getenv("COMFYUI_TIMEOUT_S", "30"))
COMFYUI_JOB_TIMEOUT_S = float(os.getenv("COMFYUI_JOB_TIMEOUT_S", "3600"))
DEFAULT_FPS = float(os.getenv("NOVELA_FPS", "24"))
DEFAULT_BREATHING_ROOM_S = float(os.getenv("NOVELA_BREATHING_ROOM_S", "1.5"))
MAX_FRAMES = int(os.getenv("NOVELA_MAX_FRAMES", "241"))


def storage_root() -> Path:
    """Drive no Colab; pasta local quando o mount do Drive não existe."""
    configured = os.getenv("NOVELA_STORAGE_ROOT")
    if configured:
        return Path(configured).expanduser().resolve()
    drive = Path("/content/drive/MyDrive")
    if drive.is_dir() and os.access(drive, os.W_OK):
        return drive / "NovelaStudio"
    return Path("./data").resolve()


STORAGE_ROOT = storage_root()
STORAGE_ROOT.mkdir(parents=True, exist_ok=True)
