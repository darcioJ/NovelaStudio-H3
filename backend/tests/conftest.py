from __future__ import annotations

import sys
from pathlib import Path

import pytest

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))


@pytest.fixture(autouse=True)
def isolated_storage(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    storage_root = tmp_path / "storage"
    comfy_input = tmp_path / "comfy_input"
    db_path = tmp_path / "local.db"
    storage_root.mkdir(parents=True, exist_ok=True)
    comfy_input.mkdir(parents=True, exist_ok=True)

    monkeypatch.setenv("NOVELA_STORAGE_ROOT", str(storage_root))
    monkeypatch.setenv("COMFYUI_INPUT_DIR", str(comfy_input))
    monkeypatch.setenv("NOVELA_DB_LOCAL_PATH", str(db_path))
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("ELEVENLABS_API_KEY", raising=False)
    monkeypatch.delenv("WAN3_API_KEY", raising=False)
    monkeypatch.delenv("KLING_API_KEY", raising=False)

    from app import library

    library.initialize()
    yield {"storage_root": storage_root, "comfy_input": comfy_input, "db_path": db_path}
