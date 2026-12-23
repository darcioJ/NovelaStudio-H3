from __future__ import annotations

import os
from pathlib import Path

WORKFLOWS_DIR = Path(__file__).resolve().parents[2] / "workflows"


def get_comfyui_url() -> str:
    return os.getenv("COMFYUI_URL", "http://127.0.0.1:8188").rstrip("/")


def get_comfyui_ws_url() -> str:
    return os.getenv("COMFYUI_WS_URL", "ws://127.0.0.1:8188").rstrip("/")


def get_comfyui_input_dir() -> Path:
    return Path(os.getenv("COMFYUI_INPUT_DIR", "/content/ComfyUI/input")).expanduser()


def get_comfyui_timeout_s() -> float:
    return float(os.getenv("COMFYUI_TIMEOUT_S", "30"))


def get_comfyui_job_timeout_s() -> float:
    return float(os.getenv("COMFYUI_JOB_TIMEOUT_S", "3600"))


def get_default_fps() -> float:
    return float(os.getenv("NOVELA_FPS", "24"))


def get_default_breathing_room_s() -> float:
    return float(os.getenv("NOVELA_BREATHING_ROOM_S", "1.5"))


def get_max_frames() -> int:
    # 243 = 17*14 + 5, cobre 10s @ 24fps (241 -> 243 alinhado ao grid H3).
    return int(os.getenv("NOVELA_MAX_FRAMES", "243"))


def get_storage_root() -> Path:
    """Drive no Colab; pasta local quando o mount do Drive não existe."""
    configured = os.getenv("NOVELA_STORAGE_ROOT")
    if configured:
        root = Path(configured).expanduser().resolve()
    else:
        drive = Path("/content/drive/MyDrive")
        if drive.is_dir() and os.access(drive, os.W_OK):
            root = drive / "NovelaStudio"
        else:
            root = Path("./data").resolve()
    root.mkdir(parents=True, exist_ok=True)
    return root


def get_db_local_path() -> Path:
    path = Path(os.getenv("NOVELA_DB_LOCAL_PATH", "/tmp/novelastudio.db")).expanduser()
    path.parent.mkdir(parents=True, exist_ok=True)
    return path


# Constantes de conveniência para compatibilidade com importações existentes.
COMFYUI_URL = get_comfyui_url()
COMFYUI_WS_URL = get_comfyui_ws_url()
COMFYUI_INPUT_DIR = get_comfyui_input_dir()
COMFYUI_TIMEOUT_S = get_comfyui_timeout_s()
COMFYUI_JOB_TIMEOUT_S = get_comfyui_job_timeout_s()
DEFAULT_FPS = get_default_fps()
DEFAULT_BREATHING_ROOM_S = get_default_breathing_room_s()
MAX_FRAMES = get_max_frames()
STORAGE_ROOT = get_storage_root()
