from __future__ import annotations

import asyncio
import json
from pathlib import Path
from unittest.mock import AsyncMock, patch

import pytest
from fastapi.testclient import TestClient

from app.comfyui import ComfyUIClient
from app.library import create_job, get_job, recover_interrupted_jobs, update_job
from app.queue_worker import GenerationError, execute_generation
from main import app

ROOT = Path(__file__).resolve().parents[2]


def _load_omni_template() -> dict:
    return json.loads((ROOT / "workflows" / "minimax_h3_omni_ref2va_api.json").read_text(encoding="utf-8"))


def _omni_bindings() -> dict:
    return {
        "prompt": {"node_id": "15", "input_name": "prompt", "value": ""},
        "audio": {"node_id": "14", "input_name": "audio", "value": ""},
        "total_frames": {"node_id": "15", "input_name": "length", "value": 124},
        "seed": {"node_id": "18", "input_name": "noise_seed", "value": 42},
        **{f"image{i}": {"node_id": str(4 + i), "input_name": "image", "value": ""} for i in range(1, 10)},
    }


def _fake_omni_object_info() -> dict:
    return {
        "UNETLoader": {"input": {"required": {"unet_name": ["STRING"], "weight_dtype": ["STRING"]}}},
        "CLIPLoader": {"input": {"required": {"clip_name": ["STRING"], "type": ["STRING"]}}},
        "VAELoader": {"input": {"required": {"vae_name": ["STRING"]}}},
        "LoadImage": {"input": {"required": {"image": ["STRING"]}}},
        "LoadAudio": {"input": {"required": {"audio": ["STRING"]}}},
        "MiniMaxH3ReferenceToVideo": {"input": {"required": {"clip": ["CLIP"], "vae": ["VAE"], "audio_vae": ["VAE"], "prompt": ["STRING"], "width": ["INT"], "height": ["INT"], "length": ["INT"]}}},
        "KSamplerSelect": {"input": {"required": {"sampler_name": ["STRING"]}}},
        "BasicScheduler": {"input": {"required": {"model": ["MODEL"], "scheduler": ["STRING"], "steps": ["INT"], "denoise": ["FLOAT"]}}},
        "RandomNoise": {"input": {"required": {"noise_seed": ["INT"]}}},
        "BasicGuider": {"input": {"required": {"model": ["MODEL"], "conditioning": ["CONDITIONING"]}}},
        "SamplerCustomAdvanced": {"input": {"required": {"noise": ["NOISE"], "guider": ["GUIDER"], "sampler": ["SAMPLER"], "sigmas": ["SIGMAS"], "latent_image": ["LATENT"]}}},
        "VAEDecode": {"input": {"required": {"samples": ["LATENT"], "vae": ["VAE"]}}},
        "VAEDecodeAudio": {"input": {"required": {"samples": ["LATENT"], "vae": ["VAE"]}}},
        "CreateVideo": {"input": {"required": {"images": ["IMAGE"], "audio": ["AUDIO"], "fps": ["INT"]}}},
        "SaveVideo": {"input": {"required": {"video": ["VIDEO"], "filename_prefix": ["STRING"]}}},
        "LoraLoaderModelOnly": {"input": {"required": {"model": ["MODEL"], "lora_name": ["STRING"], "strength_model": ["FLOAT"]}}},
    }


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


@pytest.mark.asyncio
async def test_omni_prompt_only_prunes_audio_and_images():
    comfy = ComfyUIClient(base_url="http://127.0.0.1:9999", ws_url="ws://127.0.0.1:9999")
    captured: dict = {}

    async def fake_submit(workflow, on_event=None, profile=None):
        captured["workflow"] = workflow
        return {"prompt_id": "omni-1", "arquivos_persistidos": []}

    bindings = _omni_bindings()
    bindings["prompt"]["value"] = "Dramatic slow dolly-in across an empty rain-soaked street."
    payload = {
        "modo": "omni",
        "provider": "comfyui_local",
        "workflow": _load_omni_template(),
        "bindings": bindings,
        "prompt_original": bindings["prompt"]["value"],
        "prompt_usado": bindings["prompt"]["value"],
        "duracao_s": 5.0,
        "usar_duracao_audio": False,
        "fps": 24,
        "referencias": [],
    }
    with (
        patch.object(comfy, "object_info", AsyncMock(return_value=_fake_omni_object_info())),
        patch.object(comfy, "submit_and_wait", side_effect=fake_submit),
    ):
        await execute_generation(payload, comfy)

    wf = captured["workflow"]
    assert "14" not in wf  # LoadAudio podado
    for nid in range(5, 14):
        assert str(nid) not in wf  # LoadImage 5..13 podados
    ref_inputs = wf["15"]["inputs"]
    assert "ref_audios.ref_audio_0" not in ref_inputs
    assert not any(k.startswith("ref_images.") for k in ref_inputs)
    assert ref_inputs["length"] == 124


@pytest.mark.asyncio
async def test_omni_single_image_without_audio():
    comfy = ComfyUIClient(base_url="http://127.0.0.1:9999", ws_url="ws://127.0.0.1:9999")
    captured: dict = {}

    async def fake_submit(workflow, on_event=None, profile=None):
        captured["workflow"] = workflow
        return {"prompt_id": "omni-2", "arquivos_persistidos": []}

    bindings = _omni_bindings()
    bindings["prompt"]["value"] = "@image1 turns around slowly."
    bindings["image1"]["value"] = "novelastudio/alana.png"
    payload = {
        "modo": "omni",
        "provider": "comfyui_local",
        "workflow": _load_omni_template(),
        "bindings": bindings,
        "prompt_usado": bindings["prompt"]["value"],
        "duracao_s": 5.0,
        "fps": 24,
        "referencias": [{"slot": "@image1", "origem": "elenco", "entity_id": "alana"}],
    }
    with (
        patch.object(comfy, "object_info", AsyncMock(return_value=_fake_omni_object_info())),
        patch.object(comfy, "submit_and_wait", side_effect=fake_submit),
    ):
        await execute_generation(payload, comfy)

    wf = captured["workflow"]
    assert "5" in wf and wf["5"]["inputs"]["image"] == "novelastudio/alana.png"
    assert "14" not in wf  # LoadAudio podado
    for nid in range(6, 14):
        assert str(nid) not in wf
    assert "ref_images.ref_image_0" in wf["15"]["inputs"]
    assert "ref_audios.ref_audio_0" not in wf["15"]["inputs"]


@pytest.mark.asyncio
async def test_omni_audio_with_manual_duration_override(isolated_storage: dict):
    audio_file = isolated_storage["storage_root"] / "Áudios" / "guia.wav"
    audio_file.parent.mkdir(parents=True, exist_ok=True)
    proc = await asyncio.create_subprocess_exec(
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-f", "lavfi", "-i", "sine=frequency=440:duration=4.5", str(audio_file),
    )
    await proc.communicate()

    comfy = ComfyUIClient(base_url="http://127.0.0.1:9999", ws_url="ws://127.0.0.1:9999")
    captured: dict = {}

    async def fake_submit(workflow, on_event=None, profile=None):
        captured["workflow"] = workflow
        return {"prompt_id": "omni-3", "arquivos_persistidos": []}

    bindings = _omni_bindings()
    bindings["prompt"]["value"] = "Close-up dialogue."
    bindings["audio"]["value"] = "guia.wav"
    payload = {
        "modo": "omni",
        "provider": "comfyui_local",
        "workflow": _load_omni_template(),
        "bindings": bindings,
        "prompt_usado": bindings["prompt"]["value"],
        "audio_path": str(audio_file),
        "duracao_s": 3.0,
        "usar_duracao_audio": False,
        "fps": 24,
        "referencias": [],
    }
    with (
        patch.object(comfy, "object_info", AsyncMock(return_value=_fake_omni_object_info())),
        patch.object(comfy, "submit_and_wait", side_effect=fake_submit),
    ):
        await execute_generation(payload, comfy)

    wf = captured["workflow"]
    assert "14" in wf and wf["14"]["inputs"]["audio"] == "guia.wav"
    assert "ref_audios.ref_audio_0" in wf["15"]["inputs"]
    # 3.0s @ 24fps = 73 -> alinhado 17k+5 = 73
    assert wf["15"]["inputs"]["length"] == 73


@pytest.mark.asyncio
async def test_omni_completely_empty_is_rejected():
    comfy = ComfyUIClient(base_url="http://127.0.0.1:9999", ws_url="ws://127.0.0.1:9999")
    payload = {
        "modo": "omni",
        "provider": "comfyui_local",
        "workflow": _load_omni_template(),
        "bindings": _omni_bindings(),
        "prompt_original": "",
        "prompt_usado": "",
        "referencias": [],
    }
    with pytest.raises(GenerationError, match="prompt, uma referência visual ou um áudio"):
        await execute_generation(payload, comfy)

    with patch("app.queue_worker.QueueManager.start", lambda self: None):
        with TestClient(app) as client:
            resp = client.post(
                "/api/queue",
                json={
                    "modo": "omni",
                    "workflow": _load_omni_template(),
                    "bindings": _omni_bindings(),
                    "prompt_original": "",
                    "prompt_usado": "",
                    "referencias": [],
                },
            )
            assert resp.status_code == 422
