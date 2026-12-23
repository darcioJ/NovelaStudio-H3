from __future__ import annotations

import asyncio
import json
import os
import re
from datetime import datetime
from pathlib import Path
from typing import Any

import httpx

from .audio import audio_duration, frame_count
from .cloud_adapters import cloud_providers_status
from .config import get_max_frames, get_storage_root
from .library import get_studio_settings, save_studio_settings
from .storage import write_atomic

GEMINI_MODEL = os.getenv("GEMINI_MODEL", "gemini-helium")

SECRET_ENV_MAP: dict[str, str] = {
    "gemini_api_key": "GEMINI_API_KEY",
    "elevenlabs_api_key": "ELEVENLABS_API_KEY",
    "wan3_api_key": "WAN3_API_KEY",
    "kling_api_key": "KLING_API_KEY",
}
_REVERSE_SECRET_MAP: dict[str, str] = {env: field for field, env in SECRET_ENV_MAP.items()}

_CLOCK = r"\d{1,2}:\d{2}(?::\d{2})?(?:\.\d+)?"
_TIME = re.compile(
    rf"(?<!\w)(?:{_CLOCK}\s*[-–]\s*{_CLOCK}|{_CLOCK}|\d+(?:\.\d+)?s\s*[-–]\s*\d+(?:\.\d+)?s|\[\d+(?:\.\d+)?s\s*[-–]\s*\d+(?:\.\d+)?s\])"
)
_BRACKET = re.compile(r"\[[^\]\n]+\]")
_REFERENCE = re.compile(r"@image[1-9]\b")
_DIALOGUE = re.compile(r'"[^"\n]*"')
_SENSITIVE_QUERY = re.compile(r"((?:key|api_key|xi-api-key|token)=)([^&\s]+)", re.IGNORECASE)


def _secrets_path() -> Path:
    return get_storage_root() / "Config" / "secrets.json"


def _stored_secrets() -> dict[str, str]:
    try:
        value = json.loads(_secrets_path().read_text(encoding="utf-8"))
        return {str(k): str(v) for k, v in value.items() if v}
    except (OSError, ValueError, AttributeError):
        return {}


def api_key(name: str) -> str | None:
    canonical = SECRET_ENV_MAP.get(name.lower(), name.upper())
    legacy = _REVERSE_SECRET_MAP.get(canonical, name.lower())
    stored = _stored_secrets()
    return os.getenv(canonical) or stored.get(canonical) or stored.get(legacy) or None


def redact_secrets(text: str) -> str:
    """Remove valores de chaves conhecidas e tokens em query strings antes de logar/exibir."""
    redacted = _SENSITIVE_QUERY.sub(r"\1[OCULTO]", text)
    for env_name in SECRET_ENV_MAP.values():
        secret = api_key(env_name)
        if secret and len(secret) >= 6:
            redacted = redacted.replace(secret, "[OCULTO]")
    return redacted


def update_secrets(values: dict[str, Any]) -> dict[str, Any]:
    secrets = _stored_secrets()
    for raw_key, raw_value in values.items():
        if raw_key in {"default_fps", "default_breathing_room_s"}:
            continue
        canonical = SECRET_ENV_MAP.get(raw_key.lower())
        if not canonical:
            continue
        legacy = _REVERSE_SECRET_MAP[canonical]
        if raw_value is None:
            continue
        text = str(raw_value).strip()
        if text:
            secrets[canonical] = text
            secrets.pop(legacy, None)
        else:
            secrets.pop(canonical, None)
            secrets.pop(legacy, None)

    path = _secrets_path()
    write_atomic(path, json.dumps(secrets, indent=2).encode("utf-8"))
    try:
        path.chmod(0o600)
    except OSError:
        pass

    if "default_fps" in values or "default_breathing_room_s" in values:
        save_studio_settings(
            default_fps=values.get("default_fps"),
            default_breathing_room_s=values.get("default_breathing_room_s"),
        )
    return config_status()


def _mask(value: str | None) -> dict[str, Any]:
    if not value:
        return {"configured": False, "mascara": None}
    suffix = value[-4:] if len(value) >= 4 else value
    return {"configured": True, "mascara": f"••••{suffix}"}


def config_status() -> dict[str, Any]:
    settings = get_studio_settings()
    return {
        "gemini_api_key": _mask(api_key("GEMINI_API_KEY")),
        "elevenlabs_api_key": _mask(api_key("ELEVENLABS_API_KEY")),
        "wan3_api_key": _mask(api_key("WAN3_API_KEY")),
        "kling_api_key": _mask(api_key("KLING_API_KEY")),
        "gemini_model": os.getenv("GEMINI_MODEL", GEMINI_MODEL),
        "default_fps": settings["default_fps"],
        "default_breathing_room_s": settings["default_breathing_room_s"],
        "cloud_providers": cloud_providers_status(),
    }


def protected_items(prompt: str) -> list[str]:
    items = _TIME.findall(prompt) + _BRACKET.findall(prompt) + _REFERENCE.findall(prompt) + _DIALOGUE.findall(prompt)
    return list(dict.fromkeys(items))


def _append_missing(prompt: str, original_protected: list[str]) -> tuple[str, list[str]]:
    result = prompt.strip()
    missing = [item for item in original_protected if item not in result]
    if missing:
        result = f"{result.rstrip()} {' '.join(missing)}".strip()
    return result, missing


async def optimize_prompt(prompt: str, context: str = "") -> dict[str, Any]:
    key = api_key("GEMINI_API_KEY")
    if not key:
        raise RuntimeError("Configure GEMINI_API_KEY para usar o Diretor IA.")
    protected = protected_items(prompt)
    model_name = os.getenv("GEMINI_MODEL", GEMINI_MODEL)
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
        response = client.models.generate_content(model=model_name, contents=instructions)
        return (response.text or "").strip()

    try:
        candidate = await asyncio.wait_for(asyncio.to_thread(request), timeout=90)
    except asyncio.TimeoutError as exc:
        raise RuntimeError("Tempo esgotado ao consultar o Gemini. Tente novamente.") from exc
    except Exception as exc:
        raise RuntimeError(
            f"O Gemini não respondeu corretamente. Confira a chave, o modelo e a conexão. ({redact_secrets(str(exc))})"
        ) from exc
    if not candidate:
        raise RuntimeError("O Gemini não retornou um prompt otimizado.")

    optimized, missing = _append_missing(candidate, protected)
    warnings: list[str] = []
    if missing:
        warnings.append(
            "O Gemini omitiu elementos protegidos; eles foram preservados literalmente ao final para revisão."
        )
    words = len(optimized.split())
    if not 35 <= words <= 70:
        warnings.append(f"A sugestão contém {words} palavras; o alvo recomendado é de 35 a 70.")
    return {
        "prompt_original": prompt,
        "prompt_otimizado": optimized,
        "avisos": warnings,
        "tags_preservadas": protected,
        "elementos_omitidos": missing,
        "revisao_recomendada": bool(warnings),
    }


async def break_scene(
    description: str,
    entities: list[dict[str, Any]],
    resolution: str,
    aspect_ratio: str,
) -> list[dict[str, Any]]:
    key = api_key("GEMINI_API_KEY")
    if not key:
        raise RuntimeError("Configure GEMINI_API_KEY para usar o Diretor IA.")
    from .schemas import SceneTake

    model_name = os.getenv("GEMINI_MODEL", GEMINI_MODEL)
    available_slots = {
        str(item.get("slot"))
        for item in entities
        if isinstance(item, dict) and isinstance(item.get("slot"), str)
    }
    prompt = (
        "Divida a cena em takes cinematográficos editáveis. Retorne somente um array JSON conforme o schema "
        "com os campos: ordem, tipo_workflow, titulo, prompt_visual, fala_ptbr, personagem_falante, "
        "referencias_sugeridas (@image1..@image9), movimento (fixo/guan, baixo, medio, alto) e duracao_estimada_s. "
        "Em tipo_workflow, use exatamente um destes valores: I2V_FirstFrame, I2V_FirstLastFrame, "
        "Omni_Ref2VA_Audio ou Text2Video. Não use abreviações como i2v, omni ou t2v. "
        "Use somente os slots listados nas referências disponíveis. I2V_FirstFrame precisa de uma referência visual, "
        "I2V_FirstLastFrame precisa de duas referências visuais distintas, e Text2Video deve ser usado quando não houver "
        "frame inicial. Omni_Ref2VA_Audio usa referências visuais e aceita áudio opcional. Inclua em referencias_sugeridas "
        "todos os slots usados pelo take; sem referência, retorne []. A fala em fala_ptbr não substitui um arquivo de áudio. "
        "Não enfileire nem gere mídia. Falas devem permanecer em português brasileiro.\n"
        f"Resolução: {resolution}; proporção: {aspect_ratio}\n"
        f"Referências disponíveis: {json.dumps(entities, ensure_ascii=False)}\nCena: {description}"
    )

    def request() -> str:
        from google import genai

        client = genai.Client(api_key=key)
        response = client.models.generate_content(
            model=model_name,
            contents=prompt,
            config={"response_mime_type": "application/json"},
        )
        return response.text or "[]"

    try:
        raw = await asyncio.wait_for(asyncio.to_thread(request), timeout=90)
        decoded = json.loads(raw)
        if not isinstance(decoded, list):
            raise ValueError("A resposta esperada deve ser uma lista JSON de takes.")
        allowed = available_slots
        ordered_slots = [f"@image{i}" for i in range(1, 10) if f"@image{i}" in allowed]
        takes: list[dict[str, Any]] = []
        for item in decoded:
            take = SceneTake.model_validate(item)
            take.referencias_sugeridas = [slot for slot in take.referencias_sugeridas if slot in allowed]
            # O Gemini às vezes escolhe I2V mas esquece de associar o frame.
            # Vincula então os primeiros slots explicitamente escolhidos no Diretor.
            if take.tipo_workflow == "I2V_FirstLastFrame" and len(ordered_slots) < 2:
                take.tipo_workflow = "I2V_FirstFrame" if ordered_slots else "Text2Video"
            if take.tipo_workflow == "I2V_FirstFrame" and not take.referencias_sugeridas and ordered_slots:
                take.referencias_sugeridas = ordered_slots[:1]
            elif take.tipo_workflow == "I2V_FirstLastFrame" and len(take.referencias_sugeridas) < 2:
                take.referencias_sugeridas = ordered_slots[:2]
            elif take.tipo_workflow == "Omni_Ref2VA_Audio" and not take.referencias_sugeridas and ordered_slots:
                take.referencias_sugeridas = ordered_slots
            takes.append(take.model_dump())
        return takes
    except asyncio.TimeoutError as exc:
        raise RuntimeError("Tempo esgotado ao consultar o Gemini.") from exc
    except (json.JSONDecodeError, ValueError) as exc:
        raise RuntimeError(f"O Gemini retornou roteiro inválido: {exc}") from exc
    except Exception as exc:
        raise RuntimeError(
            f"O Gemini falhou ao analisar a cena. Confira a chave, o modelo e a conexão. ({redact_secrets(str(exc))})"
        ) from exc


async def elevenlabs_audio(
    mode: str,
    voice_id: str,
    destination: Path,
    text: str | None = None,
    source: Path | None = None,
    model_id: str | None = None,
    fps: float | None = None,
    margem_respiro_s: float | None = None,
) -> dict[str, Any]:
    key = api_key("ELEVENLABS_API_KEY")
    if not key:
        raise RuntimeError("Configure ELEVENLABS_API_KEY para usar voz ElevenLabs.")
    headers = {"xi-api-key": key, "Accept": "audio/mpeg"}
    base = "https://api.elevenlabs.io/v1"
    timeout = httpx.Timeout(120, connect=15)
    try:
        async with httpx.AsyncClient(timeout=timeout) as client:
            if mode == "tts":
                if not text or not text.strip():
                    raise ValueError("Informe o texto em PT-BR para TTS.")
                response = await client.post(
                    f"{base}/text-to-speech/{voice_id}",
                    headers=headers,
                    params={"output_format": "mp3_44100_128"},
                    json={"text": text, "model_id": model_id or "eleven_multilingual_v2"},
                )
            elif mode == "sts":
                if source is None or not source.is_file():
                    raise ValueError("Envie um áudio-guia existente para STS.")
                with source.open("rb") as audio:
                    content_type = "audio/wav" if source.suffix.lower() == ".wav" else "audio/mpeg"
                    response = await client.post(
                        f"{base}/speech-to-speech/{voice_id}",
                        headers=headers,
                        params={"output_format": "mp3_44100_128"},
                        data={"model_id": model_id or "eleven_multilingual_v2"},
                        files={"audio": (source.name, audio, content_type)},
                    )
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

    settings = get_studio_settings()
    duration = await audio_duration(destination)
    calc = frame_count(
        duration,
        fps if fps is not None else settings["default_fps"],
        margem_respiro_s if margem_respiro_s is not None else settings["default_breathing_room_s"],
        get_max_frames(),
    )
    metadata = {
        "modo": mode,
        "voice_id": voice_id,
        "texto": text,
        "criado_em": datetime.now().astimezone().isoformat(),
        **calc,
    }
    write_atomic(destination.with_suffix(".json"), json.dumps(metadata, ensure_ascii=False, indent=2).encode("utf-8"))
    return {"arquivo_local": str(destination), "metadados": metadata}
