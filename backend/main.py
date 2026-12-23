from __future__ import annotations

import asyncio
import json
import os
import re
import shutil
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Literal
from uuid import uuid4

from fastapi import FastAPI, File, HTTPException, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from app.audio import audio_duration, build_scene_zip, concat_takes_ffmpeg, frame_count
from app.comfyui import ComfyUIClient, ComfyUIError
from app.config import (
    WORKFLOWS_DIR,
    get_comfyui_input_dir,
    get_default_breathing_room_s,
    get_default_fps,
    get_max_frames,
    get_storage_root,
)
from app.integrations import break_scene, config_status, elevenlabs_audio, optimize_prompt, update_secrets
from app.library import (
    clear_finished_jobs,
    delete_asset,
    delete_entity,
    delete_take,
    get_asset,
    get_entity,
    get_studio_settings,
    get_take,
    list_chapter_takes,
    list_assets,
    list_entities,
    list_jobs,
    list_scene_takes,
    list_takes,
    prioritize_job,
    save_asset,
    save_entity,
    update_take_meta,
)
from app.queue_worker import GenerationError, QueueManager, execute_generation
from app.storage import safe_filename, save_upload, write_atomic

comfy = ComfyUIClient()
_queue_sockets: set[WebSocket] = set()


async def _publish_queue(message: dict[str, Any]) -> None:
    stale: list[WebSocket] = []
    for socket in tuple(_queue_sockets):
        try:
            await socket.send_json(message)
        except Exception:
            stale.append(socket)
    for socket in stale:
        _queue_sockets.discard(socket)


queue_manager = QueueManager(comfy, _publish_queue)


@asynccontextmanager
async def lifespan(_: FastAPI):
    queue_manager.start()
    try:
        yield
    finally:
        await queue_manager.stop()


app = FastAPI(title="NovelaStudio H3 — Backend", version="0.2.0", lifespan=lifespan)


class FrameEstimateRequest(BaseModel):
    audio_path: str
    fps: float | None = Field(default=None, gt=0)
    margem_respiro_s: float | None = Field(default=None, ge=0)


class Binding(BaseModel):
    node_id: str
    input_name: str
    value: Any = None


class GenerateRequest(BaseModel):
    modo: Literal["i2v", "omni", "t2v", "image"]
    workflow: dict[str, Any] = Field(default_factory=dict)
    bindings: dict[str, Binding] = Field(default_factory=dict)
    audio_path: str | None = None
    duracao_s: float | None = Field(default=None, gt=0, le=15)
    usar_duracao_audio: bool = True
    fps: float = Field(default=get_default_fps(), gt=0)
    margem_respiro_s: float = Field(default=get_default_breathing_room_s(), ge=0)
    capitulo: int = Field(default=1, ge=1)
    cena: int = Field(default=1, ge=1)
    take: int | None = Field(default=None, ge=1)
    titulo: str | None = None
    prompt_original: str = ""
    prompt_usado: str = ""
    seed: int | None = None
    resolucao: str = "720p"
    aspect_ratio: str = "16:9"
    movimento: str = "medio"
    referencias: list[dict[str, Any]] = Field(default_factory=list)
    provider: Literal["comfyui_local", "wan3", "kling"] = "comfyui_local"
    variacoes: int = Field(default=1, ge=1, le=4)


class CharacterInput(BaseModel):
    nome: str = Field(min_length=1, max_length=120)
    prompt_ancora_en: str = Field(min_length=1, max_length=4000)
    elevenlabs_voice_id: str | None = None


class LocationInput(BaseModel):
    nome: str = Field(min_length=1, max_length=120)
    prompt_ancora_en: str = Field(min_length=1, max_length=4000)


class ReferenceChoice(BaseModel):
    tipo: Literal["elenco", "locacao", "ativo"]
    id: str
    angulo: Literal["close", "frente", "perfil", "costas"] | None = None
    indice_foto: int | None = Field(default=None, ge=0)


class ReferenceAllocation(BaseModel):
    referencias: list[ReferenceChoice] = Field(max_length=9)
    prompt: str = ""
    incluir_ancoras: bool = False


class OptimizePromptRequest(BaseModel):
    prompt_original: str = Field(min_length=1)
    contexto: str = ""


class SceneBreakRequest(BaseModel):
    descricao: str = Field(min_length=1)
    entidades: list[dict[str, Any]] = Field(default_factory=list)
    resolucao: str = "720p"
    aspect_ratio: Literal["16:9", "9:16"] = "16:9"


class SecretsInput(BaseModel):
    gemini_api_key: str | None = None
    elevenlabs_api_key: str | None = None
    wan3_api_key: str | None = None
    kling_api_key: str | None = None
    default_fps: float | None = Field(default=None, gt=0)
    default_breathing_room_s: float | None = Field(default=None, ge=0)


class ElevenLabsRequest(BaseModel):
    modo: Literal["tts", "sts"]
    personagem_id: str | None = None
    voice_id: str | None = None
    texto: str | None = None
    audio_path: str | None = None
    model_id: str | None = None
    fps: float | None = Field(default=None, gt=0)
    margem_respiro_s: float | None = Field(default=None, ge=0)


class ContinuityRequest(BaseModel):
    video_path: str
    timestamp_s: float | None = Field(default=None, ge=0)


class ConcatSceneRequest(BaseModel):
    resolucao: str = "720p"
    aspect_ratio: Literal["16:9", "9:16"] = "16:9"
    fps: int = Field(default=24, ge=12, le=60)
    somente_aprovados: bool = False


class TakeMetaUpdate(BaseModel):
    aprovado: bool | None = None
    nota: str | None = Field(default=None, max_length=2000)


_WORKFLOW_FILES: dict[str, str] = {
    "i2v": "minimax_h3_i2v_api.json",
    "omni": "minimax_h3_omni_ref2va_api.json",
    "t2v": "minimax_h3_t2v_api.json",
    "image": "ph3_image_flux_api.json",
}

_DEFAULT_BINDINGS: dict[str, dict[str, dict[str, str]]] = {
    "i2v": {
        "prompt": {"node_id": "6", "input_name": "prompt"},
        "first_frame": {"node_id": "5", "input_name": "image"},
        "last_frame": {"node_id": "17", "input_name": "image"},
        "total_frames": {"node_id": "6", "input_name": "length"},
        "seed": {"node_id": "9", "input_name": "noise_seed"},
        "fps": {"node_id": "14", "input_name": "fps"},
        "width": {"node_id": "6", "input_name": "width"},
        "height": {"node_id": "6", "input_name": "height"},
    },
    "omni": {
        "prompt": {"node_id": "15", "input_name": "prompt"},
        "audio": {"node_id": "14", "input_name": "audio"},
        "total_frames": {"node_id": "15", "input_name": "length"},
        "seed": {"node_id": "18", "input_name": "noise_seed"},
        "fps": {"node_id": "23", "input_name": "fps"},
        "width": {"node_id": "15", "input_name": "width"},
        "height": {"node_id": "15", "input_name": "height"},
        **{f"image{index}": {"node_id": str(4 + index), "input_name": "image"} for index in range(1, 10)},
    },
    "t2v": {
        "prompt": {"node_id": "6", "input_name": "prompt"},
        "total_frames": {"node_id": "6", "input_name": "length"},
        "seed": {"node_id": "9", "input_name": "noise_seed"},
        "fps": {"node_id": "14", "input_name": "fps"},
        "width": {"node_id": "6", "input_name": "width"},
        "height": {"node_id": "6", "input_name": "height"},
    },
    "image": {
        "prompt": {"node_id": "2", "input_name": "text"},
        "width": {"node_id": "4", "input_name": "width"},
        "height": {"node_id": "4", "input_name": "height"},
        "seed": {"node_id": "5", "input_name": "seed"},
    },
}


def _resolution_dims(resolucao: str, aspect_ratio: str) -> tuple[int, int]:
    sizes = {
        "480p": (864, 480),
        "720p": (1280, 720),
        "1080p": (1920, 1080),
    }
    w, h = sizes.get(resolucao, (1280, 720))
    return (h, w) if aspect_ratio == "9:16" else (w, h)


def _stored_path(path_text: str) -> Path:
    root = get_storage_root().resolve()
    candidate = Path(path_text).expanduser()
    if not candidate.is_absolute():
        candidate = root / candidate
    candidate = candidate.resolve()
    try:
        candidate.relative_to(root)
    except ValueError as exc:
        raise HTTPException(400, "O caminho deve estar dentro da pasta de persistência do NovelaStudio.") from exc
    if not candidate.is_file():
        raise HTTPException(404, "Arquivo não encontrado na pasta de persistência.")
    return candidate


@app.get("/api/health")
async def health() -> dict[str, Any]:
    storage = get_storage_root()
    try:
        stats = await comfy.system_stats()
        return {
            "status": "ok",
            "comfyui": "conectado",
            "storage_root": str(storage),
            "system_stats": stats,
        }
    except ComfyUIError as exc:
        return {
            "status": "degradado",
            "comfyui": "indisponível",
            "storage_root": str(storage),
            "erro": str(exc),
        }


@app.get("/api/comfyui/object-info")
async def object_info(refresh: bool = False) -> dict[str, Any]:
    try:
        return await comfy.object_info(refresh=refresh)
    except ComfyUIError as exc:
        raise HTTPException(502, str(exc)) from exc


@app.post("/api/comfyui/free")
async def free_comfyui_vram() -> dict[str, Any]:
    try:
        await comfy.free_memory()
        return {"status": "ok", "mensagem": "VRAM liberada no ComfyUI."}
    except ComfyUIError as exc:
        raise HTTPException(502, str(exc)) from exc


@app.get("/api/workflows/{modo}")
def get_default_workflow(modo: Literal["i2v", "omni", "t2v", "image"]) -> dict[str, Any]:
    filename = _WORKFLOW_FILES[modo]
    path = WORKFLOWS_DIR / filename
    try:
        workflow = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise HTTPException(500, f"Template padrão '{filename}' indisponível: {exc}") from exc
    return {"workflow": workflow, "bindings": _DEFAULT_BINDINGS[modo], "origem": filename}


@app.post("/api/media/upload")
async def upload_media(file: UploadFile = File(...)) -> dict[str, str]:
    name = Path(file.filename or "upload").name
    suffix = Path(name).suffix.lower()
    if suffix not in {".png", ".jpg", ".jpeg", ".webp", ".wav", ".mp3", ".mp4", ".mov"}:
        raise HTTPException(400, "Formato não suportado. Envie imagem, áudio WAV/MP3 ou vídeo MP4/MOV.")
    content = await file.read()
    if not content:
        raise HTTPException(400, "O arquivo enviado está vazio.")
    if suffix in {".wav", ".mp3"}:
        path = get_storage_root() / "Áudios" / f"{uuid4().hex}_{safe_filename(name)}"
        write_atomic(path, content)
        input_dir = get_comfyui_input_dir()
        try:
            input_dir.mkdir(parents=True, exist_ok=True)
            target = input_dir / path.name
            write_atomic(target, content)
        except OSError as exc:
            raise HTTPException(
                503,
                f"Não foi possível gravar áudio em {input_dir}; configure COMFYUI_INPUT_DIR: {exc}",
            ) from exc
        asset = save_asset(
            nome=Path(name).stem,
            tipo="audio",
            relative_path=path.relative_to(get_storage_root()).as_posix(),
            mime_type="audio/wav" if suffix == ".wav" else "audio/mpeg",
            tamanho_bytes=len(content),
            comfy_name=target.name,
        )
        return {
            "arquivo_local": str(path),
            "relative_path": path.relative_to(get_storage_root()).as_posix(),
            "nome_comfyui": target.name,
            "subfolder_comfyui": "",
            "tipo": "input",
            "asset_id": asset["id"],
        }
    path = save_upload(f"{uuid4().hex}_{name}", content)
    media_types = {
        ".png": ("imagem", "image/png"),
        ".jpg": ("imagem", "image/jpeg"),
        ".jpeg": ("imagem", "image/jpeg"),
        ".webp": ("imagem", "image/webp"),
        ".mp4": ("video", "video/mp4"),
        ".mov": ("video", "video/quicktime"),
    }
    asset_kind, mime_type = media_types[suffix]
    asset = save_asset(
        nome=Path(name).stem,
        tipo=asset_kind,
        relative_path=path.relative_to(get_storage_root()).as_posix(),
        mime_type=mime_type,
        tamanho_bytes=len(content),
    )
    try:
        result = await comfy.upload(path)
    except ComfyUIError as exc:
        raise HTTPException(502, str(exc)) from exc
    return {
        "arquivo_local": str(path),
        "nome_comfyui": str(result.get("name", path.name)),
        "subfolder_comfyui": str(result.get("subfolder", "novelastudio")),
        "tipo": str(result.get("type", "input")),
        "asset_id": asset["id"],
    }


@app.get("/api/assets")
def get_assets() -> list[dict[str, Any]]:
    return list_assets()


@app.post("/api/assets", status_code=201)
async def create_asset(file: UploadFile = File(...)) -> dict[str, Any]:
    original_name = Path(file.filename or "ativo").name
    suffix = Path(original_name).suffix.lower()
    types = {
        ".png": ("imagem", "image/png", "Ativos/Imagens"),
        ".jpg": ("imagem", "image/jpeg", "Ativos/Imagens"),
        ".jpeg": ("imagem", "image/jpeg", "Ativos/Imagens"),
        ".webp": ("imagem", "image/webp", "Ativos/Imagens"),
        ".wav": ("audio", "audio/wav", "Áudios"),
        ".mp3": ("audio", "audio/mpeg", "Áudios"),
        ".mp4": ("video", "video/mp4", "Ativos/Vídeos"),
        ".mov": ("video", "video/quicktime", "Ativos/Vídeos"),
    }
    if suffix not in types:
        raise HTTPException(400, "Formato não suportado. Envie imagem, áudio WAV/MP3 ou vídeo MP4/MOV.")
    content = await file.read()
    if not content:
        raise HTTPException(400, "O arquivo enviado está vazio.")
    kind, mime_type, folder = types[suffix]
    name = safe_filename(original_name)
    relative = (Path(folder) / f"{uuid4().hex}_{name}").as_posix()
    write_atomic(get_storage_root() / relative, content)
    try:
        return save_asset(
            nome=Path(original_name).stem,
            tipo=kind,
            relative_path=relative,
            mime_type=mime_type,
            tamanho_bytes=len(content),
        )
    except Exception:
        (get_storage_root() / relative).unlink(missing_ok=True)
        raise


@app.delete("/api/assets/{asset_id}")
def remove_asset(asset_id: str) -> dict[str, bool]:
    if not delete_asset(asset_id):
        raise HTTPException(404, "Ativo não encontrado.")
    return {"removido": True}


@app.post("/api/assets/{asset_id}/prepare-audio")
def prepare_asset_audio(asset_id: str) -> dict[str, str]:
    asset = get_asset(asset_id)
    if not asset:
        raise HTTPException(404, "Ativo não encontrado.")
    if asset["tipo"] != "audio":
        raise HTTPException(422, "O ativo selecionado não é um áudio.")
    source = _stored_path(asset["relative_path"])
    input_dir = get_comfyui_input_dir()
    target = input_dir / source.name
    try:
        write_atomic(target, source.read_bytes())
    except OSError as exc:
        raise HTTPException(503, f"Não foi possível preparar o áudio no input do ComfyUI: {exc}") from exc
    return {"nome_comfyui": target.name}


@app.get("/api/cast")
def get_cast() -> list[dict[str, Any]]:
    return list_entities("character")


@app.post("/api/cast", status_code=201)
def create_character(payload: CharacterInput) -> dict[str, Any]:
    return save_entity("character", None, payload.nome.strip(), payload.prompt_ancora_en.strip(), payload.elevenlabs_voice_id)


@app.put("/api/cast/{character_id}")
def update_character(character_id: str, payload: CharacterInput) -> dict[str, Any]:
    if not get_entity("character", character_id):
        raise HTTPException(404, "Personagem não encontrado.")
    return save_entity("character", character_id, payload.nome.strip(), payload.prompt_ancora_en.strip(), payload.elevenlabs_voice_id)


@app.delete("/api/cast/{character_id}")
def remove_character(character_id: str) -> dict[str, bool]:
    character = get_entity("character", character_id)
    if not character:
        raise HTTPException(404, "Personagem não encontrado.")
    if not delete_entity("character", character_id):
        raise HTTPException(404, "Personagem não encontrado.")
    shutil.rmtree(get_storage_root() / "Elenco" / character["slug"], ignore_errors=True)
    return {"removido": True}


@app.put("/api/cast/{character_id}/photos/{angle}")
async def upload_character_photo(
    character_id: str,
    angle: Literal["close", "frente", "perfil", "costas"],
    file: UploadFile = File(...),
) -> dict[str, Any]:
    character = get_entity("character", character_id)
    if not character:
        raise HTTPException(404, "Personagem não encontrado.")
    ext = Path(file.filename or "").suffix.lower()
    if ext not in {".png", ".jpg", ".jpeg", ".webp"}:
        raise HTTPException(400, "A referência do personagem deve ser PNG, JPG ou WebP.")
    content = await file.read()
    if not content:
        raise HTTPException(400, "A foto enviada está vazia.")
    storage = get_storage_root()
    relative = (Path("Elenco") / character["slug"] / f"{angle}{ext}").as_posix()
    write_atomic(storage / relative, content)
    photos = dict(character["fotos"])
    old = photos.get(angle)
    photos[angle] = relative
    updated = save_entity(
        "character",
        character_id,
        character["nome"],
        character["prompt_ancora_en"],
        character.get("elevenlabs_voice_id"),
        photos,
    )
    if old and old != relative:
        (storage / old).unlink(missing_ok=True)
    return updated


@app.delete("/api/cast/{character_id}/photos/{angle}")
def remove_character_photo(character_id: str, angle: Literal["close", "frente", "perfil", "costas"]) -> dict[str, Any]:
    character = get_entity("character", character_id)
    if not character:
        raise HTTPException(404, "Personagem não encontrado.")
    photos = dict(character["fotos"])
    old = photos.pop(angle, None)
    updated = save_entity(
        "character",
        character_id,
        character["nome"],
        character["prompt_ancora_en"],
        character.get("elevenlabs_voice_id"),
        photos,
    )
    if old:
        (get_storage_root() / old).unlink(missing_ok=True)
    return updated


@app.get("/api/locations")
def get_locations() -> list[dict[str, Any]]:
    return list_entities("location")


@app.post("/api/locations", status_code=201)
def create_location(payload: LocationInput) -> dict[str, Any]:
    return save_entity("location", None, payload.nome.strip(), payload.prompt_ancora_en.strip())


@app.put("/api/locations/{location_id}")
def update_location(location_id: str, payload: LocationInput) -> dict[str, Any]:
    if not get_entity("location", location_id):
        raise HTTPException(404, "Locação não encontrada.")
    return save_entity("location", location_id, payload.nome.strip(), payload.prompt_ancora_en.strip())


@app.delete("/api/locations/{location_id}")
def remove_location(location_id: str) -> dict[str, bool]:
    location = get_entity("location", location_id)
    if not location:
        raise HTTPException(404, "Locação não encontrada.")
    if not delete_entity("location", location_id):
        raise HTTPException(404, "Locação não encontrada.")
    shutil.rmtree(get_storage_root() / "Locações" / location["slug"], ignore_errors=True)
    return {"removido": True}


@app.post("/api/locations/{location_id}/photos", status_code=201)
async def upload_location_photo(location_id: str, file: UploadFile = File(...)) -> dict[str, Any]:
    location = get_entity("location", location_id)
    if not location:
        raise HTTPException(404, "Locação não encontrada.")
    ext = Path(file.filename or "").suffix.lower()
    if ext not in {".png", ".jpg", ".jpeg", ".webp"}:
        raise HTTPException(400, "A referência da locação deve ser PNG, JPG ou WebP.")
    content = await file.read()
    if not content:
        raise HTTPException(400, "A foto enviada está vazia.")
    numbers = [
        int(match.group(1))
        for item in location["fotos"]
        if (match := re.search(r"ref_(\d+)", Path(item).stem))
    ]
    number = max(numbers, default=0) + 1
    relative = (Path("Locações") / location["slug"] / f"ref_{number:02d}{ext}").as_posix()
    write_atomic(get_storage_root() / relative, content)
    photos = [*location["fotos"], relative]
    return save_entity("location", location_id, location["nome"], location["prompt_ancora_en"], fotos=photos)


@app.delete("/api/locations/{location_id}/photos/{index}")
def remove_location_photo(location_id: str, index: int) -> dict[str, Any]:
    location = get_entity("location", location_id)
    if not location:
        raise HTTPException(404, "Locação não encontrada.")
    if index < 0 or index >= len(location["fotos"]):
        raise HTTPException(404, "Foto de locação não encontrada.")
    photos = list(location["fotos"])
    old = photos.pop(index)
    (get_storage_root() / old).unlink(missing_ok=True)
    return save_entity("location", location_id, location["nome"], location["prompt_ancora_en"], fotos=photos)


@app.get("/api/takes")
def get_takes() -> list[dict[str, Any]]:
    return list_takes()


@app.get("/api/takes/{take_id}/download")
def download_take(take_id: str) -> FileResponse:
    take = get_take(take_id)
    if not take:
        raise HTTPException(404, "Take não encontrado.")
    path = _stored_path(take["output_video_path"])
    filename = f"Cap_{int(take['capitulo']):02d}_Cena_{int(take['cena']):02d}_Take_{int(take['take']):02d}.mp4"
    return FileResponse(path, media_type="video/mp4", filename=filename)


@app.patch("/api/takes/{take_id}")
def patch_take(take_id: str, payload: TakeMetaUpdate) -> dict[str, Any]:
    updated = update_take_meta(take_id, aprovado=payload.aprovado, nota=payload.nota)
    if not updated:
        raise HTTPException(404, "Take não encontrado.")
    return updated


@app.delete("/api/takes/{take_id}")
def remove_take(take_id: str) -> dict[str, bool]:
    if not delete_take(take_id):
        raise HTTPException(404, "Take não encontrado.")
    return {"removido": True}


@app.post("/api/scenes/{capitulo}/{cena}/concat")
async def concat_scene(capitulo: int, cena: int, payload: ConcatSceneRequest | None = None) -> dict[str, Any]:
    if capitulo < 1 or cena < 1:
        raise HTTPException(400, "Capítulo e cena devem ser positivos.")
    opts = payload or ConcatSceneRequest()
    takes = list_scene_takes(capitulo, cena, only_approved=opts.somente_aprovados)
    if not takes:
        detail = "Nenhum take aprovado encontrado nesta cena." if opts.somente_aprovados else "Nenhum take salvo encontrado para esta cena."
        raise HTTPException(404, detail)
    storage = get_storage_root()
    video_paths = [_stored_path(item["output_video_path"]) for item in takes]
    width, height = _resolution_dims(opts.resolucao, opts.aspect_ratio)
    scene_dir = storage / "Capítulos" / f"Cap_{capitulo:02d}" / f"Cena_{cena:02d}"
    suffix = "_Aprovados" if opts.somente_aprovados else ""
    output_path = scene_dir / f"Cena_{cena:02d}_Completa{suffix}.mp4"
    try:
        await concat_takes_ffmpeg(video_paths, output_path, width=width, height=height, fps=opts.fps)
    except (ValueError, RuntimeError) as exc:
        raise HTTPException(500, str(exc)) from exc
    relative = output_path.relative_to(storage).as_posix()
    return {
        "capitulo": capitulo,
        "cena": cena,
        "takes_unidos": len(video_paths),
        "somente_aprovados": opts.somente_aprovados,
        "output_video_path": relative,
        "download_url": f"./api/files/{relative}",
    }


@app.post("/api/chapters/{capitulo}/concat")
async def concat_chapter(capitulo: int, payload: ConcatSceneRequest | None = None) -> dict[str, Any]:
    if capitulo < 1:
        raise HTTPException(400, "Capítulo deve ser positivo.")
    opts = payload or ConcatSceneRequest()
    takes = list_chapter_takes(capitulo, only_approved=opts.somente_aprovados)
    if not takes:
        detail = (
            "Nenhum take aprovado encontrado neste capítulo."
            if opts.somente_aprovados
            else "Nenhum take salvo encontrado para este capítulo."
        )
        raise HTTPException(404, detail)
    storage = get_storage_root()
    video_paths = [_stored_path(item["output_video_path"]) for item in takes]
    width, height = _resolution_dims(opts.resolucao, opts.aspect_ratio)
    chapter_dir = storage / "Capítulos" / f"Cap_{capitulo:02d}"
    suffix = "_Aprovados" if opts.somente_aprovados else ""
    output_path = chapter_dir / f"Cap_{capitulo:02d}_Completo{suffix}.mp4"
    try:
        await concat_takes_ffmpeg(video_paths, output_path, width=width, height=height, fps=opts.fps)
    except (ValueError, RuntimeError) as exc:
        raise HTTPException(500, str(exc)) from exc
    relative = output_path.relative_to(storage).as_posix()
    return {
        "capitulo": capitulo,
        "takes_unidos": len(video_paths),
        "somente_aprovados": opts.somente_aprovados,
        "output_video_path": relative,
        "download_url": f"./api/files/{relative}",
    }


@app.get("/api/scenes/{capitulo}/{cena}/zip")
def export_scene_zip(capitulo: int, cena: int) -> FileResponse:
    if capitulo < 1 or cena < 1:
        raise HTTPException(400, "Capítulo e cena devem ser positivos.")
    scene_dir = get_storage_root() / "Capítulos" / f"Cap_{capitulo:02d}" / f"Cena_{cena:02d}"
    zip_path = scene_dir / f"Cena_{cena:02d}.zip"
    try:
        build_scene_zip(scene_dir, zip_path, include_sidecars=True)
    except ValueError as exc:
        raise HTTPException(404, str(exc)) from exc
    return FileResponse(zip_path, media_type="application/zip", filename=f"Cap_{capitulo:02d}_Cena_{cena:02d}.zip")


@app.post("/api/references/allocate")
async def allocate_references(payload: ReferenceAllocation) -> dict[str, Any]:
    chosen: list[dict[str, Any]] = []
    paths: set[str] = set()
    storage = get_storage_root()
    for ref in payload.referencias:
        if ref.tipo == "ativo":
            asset = get_asset(ref.id)
            if not asset:
                raise HTTPException(404, f"Ativo {ref.id} não encontrado.")
            if asset["tipo"] != "imagem":
                raise HTTPException(422, f"O ativo {asset['nome']} não é uma imagem de referência.")
            entity = {
                "id": asset["id"],
                "nome": asset["nome"],
                "prompt_ancora_en": asset.get("descricao", ""),
            }
            angle = None
            path = asset["relative_path"]
        else:
            kind = "character" if ref.tipo == "elenco" else "location"
            entity = get_entity(kind, ref.id)
            if not entity:
                raise HTTPException(404, f"Referência {ref.id} não encontrada.")
        if ref.tipo == "elenco":
            photos = entity["fotos"]
            angle = ref.angulo or ("close" if "close" in photos else next(iter(photos), None))
            path = photos.get(angle) if angle else None
        elif ref.tipo == "locacao":
            angle = None
            photo_index = ref.indice_foto or 0
            path = entity["fotos"][photo_index] if photo_index < len(entity["fotos"]) else None
        if not path:
            raise HTTPException(422, f"{entity['nome']} ainda não tem foto de referência para o take.")
        if path in paths:
            raise HTTPException(422, f"A mesma foto foi selecionada mais de uma vez: {path}.")
        paths.add(path)
        slot = f"@image{len(chosen) + 1}"
        # Fotos de elenco/locações repetem nomes como close.jpg e ref_01.jpg.
        # Separe cada ficha em uma pasta própria no ComfyUI para impedir que
        # uma referência sobrescreva outra e os takes usem a imagem errada.
        reference_key = re.sub(r"[^A-Za-z0-9_-]", "_", str(entity["id"]))
        reference_subfolder = f"novelastudio/references/{reference_key}"
        try:
            uploaded = await comfy.upload(storage / path, subfolder=reference_subfolder)
        except (ComfyUIError, OSError) as exc:
            raise HTTPException(502, f"Não foi possível preparar a referência {entity['nome']} no ComfyUI: {exc}") from exc
        subfolder = str(uploaded.get("subfolder", ""))
        name = str(uploaded.get("name", Path(path).name))
        chosen.append(
            {
                "slot": slot,
                "origem": ref.tipo,
                "entity_id": entity["id"],
                "nome": entity["nome"],
                "angulo": angle,
                "indice_foto": ref.indice_foto,
                "path": path,
                "prompt_ancora_en": entity["prompt_ancora_en"],
                "comfy_valor": f"{subfolder}/{name}" if subfolder else name,
            }
        )
    result_prompt = payload.prompt
    if payload.incluir_ancoras and chosen:
        additions = " ".join(
            f"{item['slot']} {item['prompt_ancora_en']}"
            for item in chosen
            if f"{item['slot']} {item['prompt_ancora_en']}" not in result_prompt
        )
        if additions:
            result_prompt = f"{result_prompt.rstrip()} {additions}".strip()
    return {"referencias": chosen, "prompt": result_prompt}


@app.post("/api/audio/frames")
async def estimate_frames(request: FrameEstimateRequest) -> dict[str, float | int]:
    path = _stored_path(request.audio_path)
    settings = get_studio_settings()
    fps = request.fps if request.fps is not None else settings["default_fps"]
    margem = request.margem_respiro_s if request.margem_respiro_s is not None else settings["default_breathing_room_s"]
    try:
        duration = await audio_duration(path)
        return frame_count(duration, fps, margem, get_max_frames())
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


@app.post("/api/continuity/last-frame")
async def extract_last_frame(payload: ContinuityRequest) -> dict[str, str]:
    source = _stored_path(payload.video_path)
    if payload.timestamp_s is not None:
        ms = int(round(payload.timestamp_s * 1000))
        target = source.parent / f"{source.stem}_frame_{ms}ms.png"
        seek_args = ["-ss", f"{payload.timestamp_s:.3f}"]
    else:
        target = source.parent / f"{source.stem}_ultimo_frame.png"
        seek_args = ["-sseof", "-0.1"]
    temporary = target.with_name(f".{target.stem}.tmp.png")
    command = [
        "ffmpeg",
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        *seek_args,
        "-i",
        str(source),
        "-frames:v",
        "1",
        "-update",
        "1",
        str(temporary),
    ]
    try:
        process = await asyncio.create_subprocess_exec(
            *command, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE
        )
        _, stderr = await asyncio.wait_for(process.communicate(), timeout=60)
        if process.returncode != 0 or not temporary.is_file():
            raise HTTPException(
                422,
                "ffmpeg não conseguiu extrair o último frame: " + stderr.decode(errors="replace")[-1500:],
            )
        os.replace(temporary, target)
    except FileNotFoundError as exc:
        raise HTTPException(503, "ffmpeg não está instalado ou não está disponível no PATH.") from exc
    except asyncio.TimeoutError as exc:
        temporary.unlink(missing_ok=True)
        raise HTTPException(504, "Tempo esgotado ao extrair o último frame com ffmpeg.") from exc
    try:
        uploaded = await comfy.upload(target)
    except ComfyUIError as exc:
        raise HTTPException(502, f"Frame extraído, mas não foi possível enviá-lo ao ComfyUI: {exc}") from exc
    subfolder = str(uploaded.get("subfolder", ""))
    name = str(uploaded.get("name", target.name))
    return {
        "arquivo_local": str(target),
        "nome": target.name,
        "nome_comfyui": f"{subfolder}/{name}" if subfolder else name,
        "subfolder_comfyui": subfolder,
        "uso": "Frame pronto para usar como imagem inicial no próximo take.",
    }


@app.get("/api/config")
def get_config() -> dict[str, Any]:
    return config_status()


@app.put("/api/config")
def put_config(payload: SecretsInput) -> dict[str, Any]:
    return update_secrets(payload.model_dump())


@app.post("/api/director/optimize-prompt")
async def director_optimize_prompt(payload: OptimizePromptRequest) -> dict[str, Any]:
    try:
        return await optimize_prompt(payload.prompt_original, payload.contexto)
    except RuntimeError as exc:
        raise HTTPException(502, str(exc)) from exc


@app.post("/api/director/break-scene")
async def director_break_scene(payload: SceneBreakRequest) -> dict[str, Any]:
    try:
        takes = await break_scene(payload.descricao, payload.entidades, payload.resolucao, payload.aspect_ratio)
        return {"takes": takes, "enfileirado": False, "requer_aprovacao": True}
    except RuntimeError as exc:
        raise HTTPException(502, str(exc)) from exc


@app.post("/api/elevenlabs/audio")
async def generate_elevenlabs_audio(payload: ElevenLabsRequest) -> dict[str, Any]:
    voice_id = payload.voice_id
    if payload.personagem_id:
        character = get_entity("character", payload.personagem_id)
        if not character:
            raise HTTPException(404, "Personagem não encontrado.")
        voice_id = voice_id or character.get("elevenlabs_voice_id")
    if not voice_id:
        raise HTTPException(422, "Informe voice_id ou selecione personagem com voz padrão configurada.")
    source = _stored_path(payload.audio_path) if payload.audio_path else None
    destination = get_storage_root() / "Áudios" / f"{uuid4().hex}.mp3"
    try:
        result = await elevenlabs_audio(
            payload.modo,
            voice_id,
            destination,
            payload.texto,
            source,
            payload.model_id,
            fps=payload.fps,
            margem_respiro_s=payload.margem_respiro_s,
        )
        input_dir = get_comfyui_input_dir()
        try:
            input_dir.mkdir(parents=True, exist_ok=True)
            synced = input_dir / destination.name
            write_atomic(synced, destination.read_bytes())
        except OSError as exc:
            raise HTTPException(
                503,
                f"Áudio gerado, mas não foi sincronizado ao ComfyUI; configure COMFYUI_INPUT_DIR: {exc}",
            ) from exc
        asset = save_asset(
            nome=payload.texto.strip()[:72] if payload.texto else destination.stem,
            tipo="audio",
            relative_path=destination.relative_to(get_storage_root()).as_posix(),
            mime_type="audio/mpeg",
            tamanho_bytes=destination.stat().st_size,
            comfy_name=synced.name,
            descricao=f"Áudio ElevenLabs · {payload.modo}",
        )
        return {
            **result,
            "relative_path": destination.relative_to(get_storage_root()).as_posix(),
            "nome_comfyui": synced.name,
            "asset": asset,
        }
    except (RuntimeError, ValueError) as exc:
        raise HTTPException(502 if isinstance(exc, RuntimeError) else 422, str(exc)) from exc


def _validate_queue_payload(payload: dict[str, Any]) -> None:
    if payload["modo"] == "i2v" and payload["provider"] == "comfyui_local":
        first = (payload["bindings"] or {}).get("first_frame")
        if not first or first.get("value") in (None, ""):
            raise HTTPException(422, "Modo I2V exige o mapeamento 'first_frame' com uma imagem inicial.")
    if payload["modo"] == "omni" and payload["provider"] == "comfyui_local":
        has_prompt = bool((payload.get("prompt_usado") or payload.get("prompt_original") or "").strip())
        has_refs = bool(payload.get("referencias"))
        has_audio = bool(payload.get("audio_path"))
        if not (has_prompt or has_refs or has_audio):
            raise HTTPException(
                422,
                "Informe ao menos um prompt, uma referência visual ou um áudio para gerar no Modo Omni.",
            )


@app.get("/api/queue")
def get_queue() -> list[dict[str, Any]]:
    return list_jobs()


@app.delete("/api/queue/finished")
def delete_finished_queue_jobs() -> dict[str, int]:
    return {"removidos": clear_finished_jobs()}


@app.post("/api/queue/batch", status_code=202)
async def enqueue_batch_generation(request: GenerateRequest) -> dict[str, Any]:
    payload = request.model_dump()
    _validate_queue_payload(payload)
    jobs = await queue_manager.enqueue_batch(payload, variacoes=request.variacoes)
    return {"jobs": jobs, "total": len(jobs)}


@app.post("/api/queue", status_code=202)
async def enqueue_generation(request: GenerateRequest) -> dict[str, Any]:
    payload = request.model_dump()
    _validate_queue_payload(payload)
    return await queue_manager.enqueue(payload)


@app.post("/api/queue/{job_id}/retry", status_code=202)
async def retry_queue_job(job_id: str) -> dict[str, Any]:
    try:
        return await queue_manager.retry(job_id)
    except GenerationError as exc:
        raise HTTPException(exc.status_code, str(exc)) from exc


@app.post("/api/queue/{job_id}/prioritize")
def prioritize_queue_job(job_id: str) -> dict[str, Any]:
    updated = prioritize_job(job_id)
    if not updated:
        raise HTTPException(404, "Apenas jobs pendentes podem ser priorizados.")
    return updated


@app.post("/api/queue/{job_id}/cancel")
async def cancel_queue_job(job_id: str) -> dict[str, Any]:
    try:
        return await queue_manager.cancel(job_id)
    except GenerationError as exc:
        raise HTTPException(exc.status_code, str(exc)) from exc


@app.post("/api/generate")
async def generate(request: GenerateRequest) -> dict[str, Any]:
    await _publish_queue(
        {
            "tipo": "job",
            "status": "executando",
            "modo": request.modo,
            "capitulo": request.capitulo,
            "cena": request.cena,
            "take": request.take,
        }
    )

    async def report(progress: int, message: str | None) -> None:
        await _publish_queue(
            {
                "tipo": "progresso",
                "status": "executando",
                "progresso": progress,
                **({"mensagem": message} if message else {}),
            }
        )

    try:
        result = await execute_generation(request.model_dump(), comfy, on_progress=report)
        await _publish_queue(
            {
                "tipo": "job",
                "status": "concluido",
                "modo": request.modo,
                "take": result.get("take"),
                "imagem": result.get("imagem"),
            }
        )
        return result
    except GenerationError as exc:
        await _publish_queue({"tipo": "job", "status": "erro", "modo": request.modo, "mensagem": str(exc)})
        raise HTTPException(exc.status_code, str(exc)) from exc


@app.websocket("/ws/queue")
async def queue_socket(websocket: WebSocket) -> None:
    await websocket.accept()
    _queue_sockets.add(websocket)
    try:
        await websocket.send_json({"tipo": "conexao", "status": "conectado"})
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        _queue_sockets.discard(websocket)


@app.get("/api/files/{relative_path:path}")
async def serve_file(relative_path: str) -> FileResponse:
    source = _stored_path(str(get_storage_root() / relative_path))
    return FileResponse(source)


_frontend_dist = Path(__file__).resolve().parent.parent / "frontend" / "dist"
if (_frontend_dist / "assets").is_dir():
    app.mount("/assets", StaticFiles(directory=_frontend_dist / "assets"), name="frontend-assets")


@app.get("/{full_path:path}", response_class=HTMLResponse)
async def frontend_fallback(full_path: str) -> HTMLResponse:
    if full_path.startswith(("api/", "ws/")):
        raise HTTPException(404, "Rota não encontrada.")
    index = _frontend_dist / "index.html"
    if not index.is_file():
        raise HTTPException(404, "Frontend ainda não foi compilado. Execute npm run build na pasta frontend.")
    return HTMLResponse(index.read_text(encoding="utf-8"))


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("main:app", host="127.0.0.1", port=8190, reload=False)
