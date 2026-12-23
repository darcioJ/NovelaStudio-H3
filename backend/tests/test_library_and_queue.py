from __future__ import annotations

from pathlib import Path
from unittest.mock import AsyncMock, patch

import pytest
from fastapi.testclient import TestClient

from app.comfyui import ComfyUIClient
from app.library import create_job, get_job, recover_interrupted_jobs, update_job
from app.queue_worker import execute_generation
from main import app


def test_cast_and_location_crud_with_relative_paths():
    client = TestClient(app)
    c_resp = client.post("/api/cast", json={"nome": "Alana", "prompt_ancora_en": "Young Brazilian woman", "elevenlabs_voice_id": "v1"})
    assert c_resp.status_code == 201
    cid = c_resp.json()["id"]

    # Upload 4 photos
    for angle in ("close", "frente", "perfil", "costas"):
        p_resp = client.put(f"/api/cast/{cid}/photos/{angle}", files={"file": (f"{angle}.png", b"\x89PNG\r\n\x1a\n", "image/png")})
        assert p_resp.status_code == 200
        photo_path = p_resp.json()["fotos"][angle]
        assert not photo_path.startswith("/")
        assert "/content/drive" not in photo_path

    # Remove 1 photo
    d_resp = client.delete(f"/api/cast/{cid}/photos/costas")
    assert d_resp.status_code == 200
    assert "costas" not in d_resp.json()["fotos"]

    # Location CRUD
    l_resp = client.post("/api/locations", json={"nome": "Estação Central", "prompt_ancora_en": "Old coastal station"})
    assert l_resp.status_code == 201
    lid = l_resp.json()["id"]
    lp_resp = client.post(f"/api/locations/{lid}/photos", files={"file": ("ref.png", b"\x89PNG\r\n\x1a\n", "image/png")})
    assert lp_resp.status_code == 201
    assert len(lp_resp.json()["fotos"]) == 1
    assert not lp_resp.json()["fotos"][0].startswith("/")

    ld_resp = client.delete(f"/api/locations/{lid}/photos/0")
    assert ld_resp.status_code == 200
    assert len(ld_resp.json()["fotos"]) == 0


def test_recover_interrupted_jobs():
    job = create_job("i2v", "Take teste", {"modo": "i2v"})
    update_job(job["id"], status="executando", progresso=40)
    recovered = recover_interrupted_jobs()
    assert recovered == 1
    reloaded = get_job(job["id"])
    assert reloaded is not None
    assert reloaded["status"] == "erro"
    assert "reinício" in (reloaded["mensagem"] or "").lower()


def test_queue_enqueue_and_cancel():
    with patch("app.queue_worker.QueueManager.start", lambda self: None):
        with TestClient(app) as client:
            resp = client.post(
                "/api/queue",
                json={
                    "modo": "i2v",
                    "workflow": {"1": {"class_type": "SaveVideo", "inputs": {}}},
                    "bindings": {"first_frame": {"node_id": "1", "input_name": "image", "value": "frame.png"}},
                    "capitulo": 1,
                    "cena": 1,
                    "referencias": [{"slot": "@image1", "origem": "elenco", "entity_id": "abc"}],
                },
            )
            assert resp.status_code == 202
            job_id = resp.json()["id"]
            assert resp.json()["status"] == "pendente"

            listing = client.get("/api/queue")
            assert listing.status_code == 200
            assert any(item["id"] == job_id for item in listing.json())

            cancel_resp = client.post(f"/api/queue/{job_id}/cancel")
            assert cancel_resp.status_code == 200
            assert cancel_resp.json()["status"] == "cancelado"


@pytest.mark.asyncio
async def test_execute_generation_accepts_dict_references(isolated_storage: dict, tmp_path: Path):
    # Regressão do crash AttributeError: 'dict' object has no attribute 'model_dump'
    fake_mp4 = tmp_path / "render.mp4"
    fake_mp4.write_bytes(b"fake-mp4-bytes")

    comfy = ComfyUIClient(base_url="http://127.0.0.1:9999", ws_url="ws://127.0.0.1:9999")
    payload = {
        "modo": "i2v",
        "provider": "comfyui_local",
        "workflow": {"1": {"class_type": "LoadImage", "inputs": {"image": "frame.png"}}},
        "bindings": {"first_frame": {"node_id": "1", "input_name": "image", "value": "frame.png"}},
        "capitulo": 1,
        "cena": 1,
        "seed": 123,
        "referencias": [{"slot": "@image1", "origem": "elenco", "entity_id": "e1"}],
    }

    with (
        patch.object(comfy, "object_info", AsyncMock(return_value={"LoadImage": {"input": {"required": {"image": ["STRING"]}}}})),
        patch.object(comfy, "submit_and_wait", AsyncMock(return_value={"prompt_id": "p1", "arquivos_persistidos": [str(fake_mp4)]})),
    ):
        result = await execute_generation(payload, comfy)

    assert result["status"] == "concluido"
    assert result["take"]["referencias"][0]["slot"] == "@image1"
