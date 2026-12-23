from __future__ import annotations

import asyncio
import json
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from fastapi.testclient import TestClient

from app.cloud_adapters import CloudVideoAdapter, get_cloud_adapter
from app.integrations import api_key, break_scene, config_status, elevenlabs_audio, optimize_prompt, redact_secrets, update_secrets
from main import app


def test_secrets_case_normalization_and_masking():
    # Regressão do bug onde PUT /api/config salvava em minúsculas e api_key() lia em maiúsculas.
    client = TestClient(app)
    resp = client.put(
        "/api/config",
        json={
            "gemini_api_key": "AIzaSyTestSecretKey1234",
            "elevenlabs_api_key": "el_secret_key_5678",
            "wan3_api_key": "wan3_key_9012",
            "kling_api_key": "kling_key_3456",
            "default_fps": 24,
            "default_breathing_room_s": 1.8,
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["gemini_api_key"] == {"configured": True, "mascara": "••••1234"}
    assert data["elevenlabs_api_key"] == {"configured": True, "mascara": "••••5678"}
    assert data["wan3_api_key"] == {"configured": True, "mascara": "••••9012"}
    assert data["kling_api_key"] == {"configured": True, "mascara": "••••3456"}
    assert data["default_breathing_room_s"] == 1.8
    assert data["cloud_providers"]["wan3"]["configured"] is True

    # Verifica que api_key() realmente encontra as chaves salvas!
    assert api_key("GEMINI_API_KEY") == "AIzaSyTestSecretKey1234"
    assert api_key("ELEVENLABS_API_KEY") == "el_secret_key_5678"
    assert api_key("WAN3_API_KEY") == "wan3_key_9012"
    assert api_key("KLING_API_KEY") == "kling_key_3456"

    # Verifica GET /api/config nunca expõe chaves cruas
    get_resp = client.get("/api/config")
    raw = get_resp.text
    for leaked in ("AIzaSyTestSecretKey1234", "el_secret_key_5678", "wan3_key_9012", "kling_key_3456"):
        assert leaked not in raw

    # Verifica redação de logs
    assert "AIzaSyTestSecretKey1234" not in redact_secrets("erro com AIzaSyTestSecretKey1234 e ?key=abc")
    assert "abc" not in redact_secrets("https://example.com?key=abc")


@pytest.mark.asyncio
async def test_optimize_prompt_preserves_protected_elements():
    update_secrets({"gemini_api_key": "test-gemini-key-9999"})
    original = '[SILENT FOOTAGE, NO DIALOGUE, LIPS REMAIN CLOSED] 00:00-00:04 @image2 walks slowly and whispers "Fica comigo."'

    fake_response = MagicMock()
    fake_response.text = "A moody slow dolly-in tracks the woman through a dimly lit rain-soaked train station at dawn with soft tungsten rim lighting."
    fake_client = MagicMock()
    fake_client.models.generate_content.return_value = fake_response

    with patch("google.genai.Client", return_value=fake_client):
        result = await optimize_prompt(original)

    assert "[SILENT FOOTAGE, NO DIALOGUE, LIPS REMAIN CLOSED]" in result["prompt_otimizado"]
    assert "00:00-00:04" in result["prompt_otimizado"]
    assert "@image2" in result["prompt_otimizado"]
    assert '"Fica comigo."' in result["prompt_otimizado"]
    assert result["revisao_recomendada"] is True
    assert len(result["elementos_omitidos"]) == 4


@pytest.mark.asyncio
async def test_break_scene_validates_pydantic_schema():
    update_secrets({"gemini_api_key": "test-gemini-key-8888"})
    fake_takes = [
        {
            "ordem": 1,
            "tipo_workflow": "Omni_Ref2VA_Audio",
            "titulo": "Encontro na estação",
            "prompt_visual": "Slow push-in on @image1 at dawn.",
            "fala_ptbr": "Você chegou.",
            "personagem_falante": "Alana",
            "referencias_sugeridas": ["@image1"],
            "movimento": "baixo",
            "duracao_estimada_s": 5.0,
        }
    ]
    fake_response = MagicMock()
    fake_response.text = json.dumps(fake_takes)
    fake_client = MagicMock()
    fake_client.models.generate_content.return_value = fake_response

    with patch("google.genai.Client", return_value=fake_client):
        takes = await break_scene("Alana encontra Samir na estação.", [], "720p", "16:9")

    assert len(takes) == 1
    assert takes[0]["tipo_workflow"] == "Omni_Ref2VA_Audio"


@pytest.mark.asyncio
async def test_elevenlabs_tts_persists_audio_and_frames(tmp_path: Path):
    update_secrets({"elevenlabs_api_key": "el_test_key_1234"})
    wav = tmp_path / "sample.wav"
    proc = await asyncio.create_subprocess_exec(
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-f", "lavfi", "-i", "sine=frequency=440:duration=2.0", str(wav),
    )
    await proc.communicate()
    audio_bytes = wav.read_bytes()

    dest = tmp_path / "tts_out.wav"
    fake_resp = MagicMock()
    fake_resp.status_code = 200
    fake_resp.content = audio_bytes
    fake_resp.raise_for_status = lambda: None

    with patch("app.integrations.httpx.AsyncClient.post", AsyncMock(return_value=fake_resp)):
        result = await elevenlabs_audio("tts", "voice123", dest, text="Oi, Samir.")

    assert dest.is_file()
    assert dest.with_suffix(".json").is_file()
    assert result["metadados"]["total_frames"] >= 5


def test_cloud_adapter_contract():
    wan3 = get_cloud_adapter("wan3")
    kling = get_cloud_adapter("kling")
    assert isinstance(wan3, CloudVideoAdapter)
    assert isinstance(kling, CloudVideoAdapter)
    assert wan3.is_configured() is False
    update_secrets({"wan3_api_key": "wan3_live_key"})
    assert wan3.is_configured() is True
    assert config_status()["cloud_providers"]["wan3"]["configured"] is True
