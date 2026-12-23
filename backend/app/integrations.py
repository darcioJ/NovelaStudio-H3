from __future__ import annotations

import asyncio
import json
import os
import re
from pathlib import Path
from typing import Any
from uuid import uuid4

import httpx

from .audio import audio_duration, frame_count
from .config import DEFAULT_BREATHING_ROOM_S, DEFAULT_FPS, MAX_FRAMES, STORAGE_ROOT
from .library import write_atomic

SECRETS_PATH = STORAGE_ROOT / "Config" / "secrets.json"
GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-helium")
_CLOCK = r"\d{1,2}:\d{2}(?::\d{2})?(?:\.\d+)?"
_TIME = re.compile(rf"(?<!\w)(?:{_CLOCK}\s*[-–]\s*{_CLOCK}|{_CLOCK}|\d+(?:\.\d+)?s\s*[-–]\s*\d+(?:\.\d+)?s|\[\d+(?:\.\d+)?s\s*[-–]\s*\d+(?:\.\d+)?s\])")
_BRACKET = re.compile(r"\[[^\]\n]+\]")
_REFERENCE = re.compile(r"@image[1-9]\b")
_DIALOGUE = re.compile(r'"[^"\n]*"')


def _stored_secrets() -> dict[str, str]:
    try:
        value = json.loads(SECRETS_PATH.read_text())
        return {str(k): str(v) for k, v in value.items() if v}
    except (OSError, ValueError, AttributeError):
        return {}


def api_key(name: str) -> str | None:
    return os.getenv(name) or _stored_secrets().get(name)


def update_secrets(values: dict[str, str | None]) -> dict[str, Any]:
    secrets = _stored_secrets()
    for key, value in values.items():
        if value:
            secrets[key] = value.strip()
        elif value == "":
            secrets.pop(key, None)
    encoded = json.dumps(secrets, indent=2).encode()
    write_atomic(SECRETS_PATH, encoded)
    try:
        SECRETS_PATH.chmod(0o600)
    except OSError:
        pass
    return config_status()


def _mask(value: str | None) -> dict[str, Any]:
    if not value:
        return {"configured": False, "mascara": None}
    return {"configured": True, "mascara": "••••" + value[-4:]}


def config_status() -> dict[str, Any]:
    return {"gemini_api_key": _mask(api_key("GEMINI_API_KEY")),
            "elevenlabs_api_key": _mask(api_key("ELEVENLABS_API_KEY")),
            "gemini_model": GEMINI_MODEL}


def protected_items(prompt: str) -> list[str]:
    items = _TIME.findall(prompt) + _BRACKET.findall(prompt) + _REFERENCE.findall(prompt) + _DIALOGUE.findall(prompt)
    return list(dict.fromkeys(items))


def _append_missing(prompt: str, original_protected: list[str]) -> tuple[str, list[str]]:
    result = prompt.strip()
    missing: list[str] = []
    missing = [item for item in original_protected if item not in result]
    if missing:
        result = f"{result.rstrip()} {' '.join(missing)}".strip()
    return result, missing


async def optimize_prompt(prompt: str, context: str = "") -> dict[str, Any]:
    key = api_key("GEMINI_API_KEY")
    if not key:
        raise RuntimeError("Configure GEMINI_API_KEY para usar o Diretor IA.")
    protected = protected_items(prompt)
    instructions = (
        "Reescreva o prompt abaixo para geração cinematográfica no MiniMax H3. Gere entre 35 e 70 palavras, "
        "direção visual/câmera/luz/ação em inglês e falas em PT-BR literalmente entre aspas. "
        "Preserve exatamente timecodes, todas as tags entre colchetes, @image1..@image9 e falas entre aspas. "
        "Não inclua comentários nem aspas externas. Mantenha os elementos protegidos exatamente.\n"
        f"Contexto: {context or 'sem contexto adicional'}\nPrompt original:\n{prompt}"
    )

    def request() -> str:
        from google import genai
        client = genai.Client(api_key=key)
        response = client.models.generate_content(model=GEMINI_MODEL, contents=instructions)
        return (response.text or "").strip()

    try:
        candidate = await asyncio.wait_for(asyncio.to_thread(request), timeout=90)
    except asyncio.TimeoutError as exc:
        raise RuntimeError("Tempo esgotado ao consultar o Gemini. Tente novamente.") from exc
    except Exception as exc:
        raise RuntimeError("O Gemini não respondeu corretamente. Confira a chave, o modelo e a conexão.") from exc
    if not candidate:
        raise RuntimeError("O Gemini não retornou um prompt otimizado.")
    optimized, missing = _append_missing(candidate, protected)
    warnings = []
    if missing:
        warnings.append("O Gemini omitiu elementos protegidos; eles foram anexados literalmente ao final para revisão.")
    words = len(optimized.split())
    if not 35 <= words <= 70:
        warnings.append(f"A sugestão contém {words} palavras; o alvo recomendado é de 35 a 70.")
    return {"prompt_original": prompt, "prompt_otimizado": optimized, "avisos": warnings,
            "tags_preservadas": protected, "revisao_recomendada": bool(warnings)}


async def break_scene(description: str, entities: list[dict[str, Any]], resolution: str, aspect_ratio: str) -> list[dict[str, Any]]:
    key = api_key("GEMINI_API_KEY")
    if not key:
        raise RuntimeError("Configure GEMINI_API_KEY para usar o Diretor IA.")
    from .schemas import SceneTake
    prompt = ("Divida a cena em takes cinematográficos editáveis. Retorne somente JSON conforme o schema. "
              "Não enfileire nem gere mídia. Falas devem permanecer em português brasileiro.\n"
              f"Resolução: {resolution}; proporção: {aspect_ratio}\nEntidades: {json.dumps(entities, ensure_ascii=False)}\nCena: {description}")

    def request() -> str:
        from google import genai
        client = genai.Client(api_key=key)
        response = client.models.generate_content(model=GEMINI_MODEL, contents=prompt,
            config={"response_mime_type": "application/json"})
        return response.text or "[]"

    try:
        raw = await asyncio.wait_for(asyncio.to_thread(request), timeout=90)
        decoded = json.loads(raw)
        return [SceneTake.model_validate(item).model_dump() for item in decoded]
    except asyncio.TimeoutError as exc:
        raise RuntimeError("Tempo esgotado ao consultar o Gemini.") from exc
    except (json.JSONDecodeError, ValueError) as exc:
        raise RuntimeError(f"O Gemini retornou roteiro inválido: {exc}") from exc
    except Exception as exc:
        raise RuntimeError("O Gemini falhou ao analisar a cena. Confira a chave, o modelo e a conexão.") from exc


async def elevenlabs_audio(mode: str, voice_id: str, destination: Path, text: str | None = None,
                           source: Path | None = None, model_id: str | None = None) -> dict[str, Any]:
    key = api_key("ELEVENLABS_API_KEY")
    if not key:
        raise RuntimeError("Configure ELEVENLABS_API_KEY para usar voz ElevenLabs.")
    headers = {"xi-api-key": key, "Accept": "audio/mpeg"}
    base = "https://api.elevenlabs.io/v1"
    timeout = httpx.Timeout(120, connect=15)
    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            if mode == "tts":
                if not text:
                    raise ValueError("Informe o texto em PT-BR para TTS.")
                response = await client.post(f"{base}/text-to-speech/{voice_id}", headers=headers,
                    params={"output_format": "mp3_44100_128"}, json={"text": text,
                    "model_id": model_id or "eleven_multilingual_v2"})
            elif mode == "sts":
                if source is None or not source.is_file():
                    raise ValueError("Envie um áudio-guia existente para STS.")
                with source.open("rb") as audio:
                    response = await client.post(f"{base}/speech-to-speech/{voice_id}", headers=headers,
                        params={"output_format": "mp3_44100_128"},
                        data={"model_id": model_id or "eleven_multilingual_v2"},
                        files={"audio": (source.name, audio, "audio/wav" if source.suffix.lower() == ".wav" else "audio/mpeg")})
            else:
                raise ValueError("Modo ElevenLabs inválido; use tts ou sts.")
            if response.status_code in (401, 403):
                raise RuntimeError("Chave ElevenLabs inválida ou sem permissão. Confira a configuração.")
            if response.status_code == 429:
                raise RuntimeError("Cota ElevenLabs excedida. Verifique o plano e tente novamente mais tarde.")
            response.raise_for_status()
            write_atomic(destination, response.content)
    except httpx.TimeoutException as exc:
        raise RuntimeError("Tempo esgotado ao consultar ElevenLabs.") from exc
    except httpx.HTTPStatusError as exc:
        raise RuntimeError(f"ElevenLabs retornou erro HTTP {exc.response.status_code}.") from exc
    duration = await audio_duration(destination)
    calc = frame_count(duration, DEFAULT_FPS, DEFAULT_BREATHING_ROOM_S, MAX_FRAMES)
    metadata = {"modo": mode, "voice_id": voice_id, "texto": text, "criado_em": __import__("datetime").datetime.now().astimezone().isoformat(), **calc}
    write_atomic(destination.with_suffix(".json"), json.dumps(metadata, ensure_ascii=False, indent=2).encode())
    return {"arquivo_local": str(destination), "metadados": metadata}
