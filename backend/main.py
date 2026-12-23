from __future__ import annotations

import asyncio
import json
import os
import re
import shutil
from pathlib import Path
from typing import Any, Literal
from uuid import uuid4

from fastapi import FastAPI, File, HTTPException, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from app.audio import align_h3_frames, audio_duration, frame_count
from app.comfyui import ComfyUIClient, ComfyUIError
from app.config import COMFYUI_INPUT_DIR, DEFAULT_BREATHING_ROOM_S, DEFAULT_FPS, MAX_FRAMES, STORAGE_ROOT
from app.integrations import break_scene, config_status, elevenlabs_audio, optimize_prompt, update_secrets
from app.library import delete_entity, get_entity, list_entities, list_takes, save_entity, save_take, write_atomic
from app.storage import safe_filename, save_upload

app = FastAPI(title="NovelaStudio H3 — Backend", version="0.1.0")
comfy = ComfyUIClient()
_queue_sockets: set[WebSocket] = set()


class FrameEstimateRequest(BaseModel):
    audio_path: str
    fps: float = Field(default=DEFAULT_FPS, gt=0)
    margem_respiro_s: float = Field(default=DEFAULT_BREATHING_ROOM_S, ge=0)


class Binding(BaseModel):
    node_id: str
    input_name: str
    value: Any = None


class GenerateRequest(BaseModel):
    modo: Literal["i2v", "omni"]
    workflow: dict[str, Any]
    bindings: dict[str, Binding] = Field(default_factory=dict)
    audio_path: str | None = None
    fps: float = Field(default=DEFAULT_FPS, gt=0)
    margem_respiro_s: float = Field(default=DEFAULT_BREATHING_ROOM_S, ge=0)
    capitulo: int = Field(default=1, ge=1)
    cena: int = Field(default=1, ge=1)
    take: int | None = Field(default=None, ge=1)
    prompt_original: str = ""
    prompt_usado: str = ""
    seed: int | None = None
    resolucao: str = "720p"
    aspect_ratio: str = "16:9"
    movimento: str = "medio"
    referencias: list[dict[str, Any]] = Field(default_factory=list)


class CharacterInput(BaseModel):
    nome: str = Field(min_length=1, max_length=120)
    prompt_ancora_en: str = Field(min_length=1, max_length=4000)
    elevenlabs_voice_id: str | None = None


class LocationInput(BaseModel):
    nome: str = Field(min_length=1, max_length=120)
    prompt_ancora_en: str = Field(min_length=1, max_length=4000)


class ReferenceChoice(BaseModel):
    tipo: Literal["elenco", "locacao"]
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


class ElevenLabsRequest(BaseModel):
    modo: Literal["tts", "sts"]
    personagem_id: str | None = None
    voice_id: str | None = None
    texto: str | None = None
    audio_path: str | None = None
    model_id: str | None = None


class ContinuityRequest(BaseModel):
    video_path: str


_workflow_root = Path(__file__).resolve().parents[1] / "workflows"
_default_bindings: dict[str, dict[str, dict[str, str]]] = {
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
}


def _stored_path(path_text: str) -> Path:
    candidate = Path(path_text).expanduser().resolve()
    try:
        candidate.relative_to(STORAGE_ROOT.resolve())
    except ValueError as exc:
        raise HTTPException(400, "O caminho deve estar dentro da pasta de persistência do NovelaStudio.") from exc
    if not candidate.is_file():
        raise HTTPException(404, "Arquivo não encontrado na pasta de persistência.")
    return candidate


def _remove_empty_load_images(workflow: dict[str, Any]) -> None:
    """Remove vazios e suas ligações, sem deixar referências penduradas."""
    empty_ids: set[str] = set()
    for node_id, node in list(workflow.items()):
        if not isinstance(node, dict) or node.get("class_type") != "LoadImage":
            continue
        image = (node.get("inputs") or {}).get("image")
        if image is None or isinstance(image, str) and not image.strip():
            empty_ids.add(str(node_id))
    if not empty_ids:
        return
    for node_id, node in list(workflow.items()):
        if not isinstance(node, dict):
            continue
        inputs = node.get("inputs") or {}
        for input_name, value in list(inputs.items()):
            if isinstance(value, list) and len(value) >= 2 and str(value[0]) in empty_ids:
                if node.get("class_type") == "MiniMaxH3ImageToVideo" and input_name == "first_frame":
                    raise HTTPException(422, "O nó first_frame está ligado a um LoadImage vazio; envie uma imagem inicial.")
                inputs.pop(input_name, None)
    for node_id in empty_ids:
        workflow.pop(node_id, None)


@app.get("/api/health")
async def health() -> dict[str, Any]:
    try:
        stats = await comfy.system_stats()
        return {"status": "ok", "comfyui": "conectado", "storage_root": str(STORAGE_ROOT), "system_stats": stats}
    except ComfyUIError as exc:
        return {"status": "degradado", "comfyui": "indisponível", "storage_root": str(STORAGE_ROOT), "erro": str(exc)}


@app.get("/api/comfyui/object-info")
async def object_info(refresh: bool = False) -> dict[str, Any]:
    try:
        return await comfy.object_info(refresh=refresh)
    except ComfyUIError as exc:
        raise HTTPException(502, str(exc)) from exc


@app.get("/api/workflows/{modo}")
def get_default_workflow(modo: Literal["i2v", "omni"]) -> dict[str, Any]:
    filename = "minimax_h3_i2v_api.json" if modo == "i2v" else "minimax_h3_omni_ref2va_api.json"
    path = _workflow_root / filename
    try:
        workflow = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise HTTPException(500, f"Template padrão MiniMax H3 indisponível: {exc}") from exc
    return {"workflow": workflow, "bindings": _default_bindings[modo], "origem": filename}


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
        path = STORAGE_ROOT / "Áudios" / f"{uuid4().hex}_{safe_filename(name)}"
        write_atomic(path, content)
    else:
        path = save_upload(f"{uuid4().hex}_{name}", content)
    if suffix in {".wav", ".mp3"}:
        # Os nós de áudio do ComfyUI leem do diretório input; /upload/image não aceita áudio.
        try:
            COMFYUI_INPUT_DIR.mkdir(parents=True, exist_ok=True)
            target = COMFYUI_INPUT_DIR / path.name
            write_atomic(target, content)
        except OSError as exc:
            raise HTTPException(503, f"Não foi possível gravar áudio em {COMFYUI_INPUT_DIR}; configure COMFYUI_INPUT_DIR: {exc}") from exc
        return {"arquivo_local": str(path), "nome_comfyui": target.name, "subfolder_comfyui": "", "tipo": "input"}
    try:
        result = await comfy.upload(path)
    except ComfyUIError as exc:
        raise HTTPException(502, str(exc)) from exc
    return {"arquivo_local": str(path), "nome_comfyui": str(result.get("name", path.name)),
            "subfolder_comfyui": str(result.get("subfolder", "novelastudio")), "tipo": str(result.get("type", "input"))}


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
    shutil.rmtree(STORAGE_ROOT / "Elenco" / character["slug"], ignore_errors=True)
    return {"removido": True}


@app.put("/api/cast/{character_id}/photos/{angle}")
async def upload_character_photo(character_id: str, angle: Literal["close", "frente", "perfil", "costas"], file: UploadFile = File(...)) -> dict[str, Any]:
    character = get_entity("character", character_id)
    if not character:
        raise HTTPException(404, "Personagem não encontrado.")
    ext = Path(file.filename or "").suffix.lower()
    if ext not in {".png", ".jpg", ".jpeg", ".webp"}:
        raise HTTPException(400, "A referência do personagem deve ser PNG, JPG ou WebP.")
    content = await file.read()
    if not content:
        raise HTTPException(400, "A foto enviada está vazia.")
    relative = (Path("Elenco") / character["slug"] / f"{angle}{ext}").as_posix()
    write_atomic(STORAGE_ROOT / relative, content)
    photos = dict(character["fotos"])
    old = photos.get(angle)
    photos[angle] = relative
    updated = save_entity("character", character_id, character["nome"], character["prompt_ancora_en"], character.get("elevenlabs_voice_id"), photos)
    if old and old != relative:
        (STORAGE_ROOT / old).unlink(missing_ok=True)
    return updated


@app.delete("/api/cast/{character_id}/photos/{angle}")
def remove_character_photo(character_id: str, angle: Literal["close", "frente", "perfil", "costas"]) -> dict[str, Any]:
    character = get_entity("character", character_id)
    if not character:
        raise HTTPException(404, "Personagem não encontrado.")
    photos = dict(character["fotos"])
    old = photos.pop(angle, None)
    updated = save_entity("character", character_id, character["nome"], character["prompt_ancora_en"], character.get("elevenlabs_voice_id"), photos)
    if old:
        (STORAGE_ROOT / old).unlink(missing_ok=True)
    return updated


@app.get("/api/locations")
def get_locations() -> list[dict[str, Any]]:
    return list_entities("location")


@app.get("/api/takes")
def get_takes() -> list[dict[str, Any]]:
    return list_takes()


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
    shutil.rmtree(STORAGE_ROOT / "Locações" / location["slug"], ignore_errors=True)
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
    numbers = [int(match.group(1)) for item in location["fotos"]
               if (match := re.search(r"ref_(\d+)", Path(item).stem))]
    number = max(numbers, default=0) + 1
    relative = (Path("Locações") / location["slug"] / f"ref_{number:02d}{ext}").as_posix()
    write_atomic(STORAGE_ROOT / relative, content)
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
    (STORAGE_ROOT / old).unlink(missing_ok=True)
    return save_entity("location", location_id, location["nome"], location["prompt_ancora_en"], fotos=photos)


@app.post("/api/references/allocate")
async def allocate_references(payload: ReferenceAllocation) -> dict[str, Any]:
    chosen: list[dict[str, Any]] = []
    paths: set[str] = set()
    for ref in payload.referencias:
        kind = "character" if ref.tipo == "elenco" else "location"
        entity = get_entity(kind, ref.id)
        if not entity:
            raise HTTPException(404, f"Referência {ref.id} não encontrada.")
        if kind == "character":
            photos = entity["fotos"]
            angle = ref.angulo or ("close" if "close" in photos else next(iter(photos), None))
            path = photos.get(angle) if angle else None
        else:
            angle = None
            photo_index = ref.indice_foto or 0
            path = entity["fotos"][photo_index] if photo_index < len(entity["fotos"]) else None
        if not path:
            raise HTTPException(422, f"{entity['nome']} ainda não tem foto de referência para o take.")
        if path in paths:
            raise HTTPException(422, f"A mesma foto foi selecionada mais de uma vez: {path}.")
        paths.add(path)
        slot = f"@image{len(chosen) + 1}"
        try:
            uploaded = await comfy.upload(STORAGE_ROOT / path)
        except (ComfyUIError, OSError) as exc:
            raise HTTPException(502, f"Não foi possível preparar a referência {entity['nome']} no ComfyUI: {exc}") from exc
        subfolder = str(uploaded.get("subfolder", ""))
        name = str(uploaded.get("name", Path(path).name))
        chosen.append({"slot": slot, "origem": ref.tipo, "entity_id": entity["id"], "nome": entity["nome"],
                       "angulo": angle, "indice_foto": ref.indice_foto, "path": path, "prompt_ancora_en": entity["prompt_ancora_en"],
                       "comfy_valor": f"{subfolder}/{name}" if subfolder else name})
    result_prompt = payload.prompt
    if payload.incluir_ancoras and chosen:
        additions = " ".join(f"{item['slot']} {item['prompt_ancora_en']}" for item in chosen
                              if f"{item['slot']} {item['prompt_ancora_en']}" not in result_prompt)
        if additions:
            result_prompt = f"{result_prompt.rstrip()} {additions}".strip()
    return {"referencias": chosen, "prompt": result_prompt}


@app.post("/api/audio/frames")
async def estimate_frames(request: FrameEstimateRequest) -> dict[str, float | int]:
    path = _stored_path(request.audio_path)
    try:
        duration = await audio_duration(path)
        return frame_count(duration, request.fps, request.margem_respiro_s, MAX_FRAMES)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


@app.post("/api/continuity/last-frame")
async def extract_last_frame(payload: ContinuityRequest) -> dict[str, str]:
    source = _stored_path(payload.video_path)
    target = source.parent / f"{source.stem}_ultimo_frame.png"
    temporary = target.with_name(f".{target.stem}.tmp.png")
    command = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-sseof", "-0.1", "-i", str(source), "-frames:v", "1", "-update", "1", str(temporary)]
    try:
        process = await asyncio.create_subprocess_exec(*command, stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE)
        _, stderr = await asyncio.wait_for(process.communicate(), timeout=60)
        if process.returncode != 0 or not temporary.is_file():
            raise HTTPException(422, "ffmpeg não conseguiu extrair o último frame: " + stderr.decode(errors="replace")[-1500:])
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
    return {"arquivo_local": str(target), "nome": target.name, "nome_comfyui": f"{subfolder}/{name}" if subfolder else name,
            "subfolder_comfyui": subfolder, "uso": "Frame pronto para usar como imagem inicial no próximo take."}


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
    destination = STORAGE_ROOT / "Áudios" / f"{uuid4().hex}.mp3"
    try:
        result = await elevenlabs_audio(payload.modo, voice_id, destination, payload.texto, source, payload.model_id)
        try:
            COMFYUI_INPUT_DIR.mkdir(parents=True, exist_ok=True)
            synced = COMFYUI_INPUT_DIR / destination.name
            write_atomic(synced, destination.read_bytes())
        except OSError as exc:
            raise HTTPException(503, f"Áudio gerado, mas não foi sincronizado ao ComfyUI; configure COMFYUI_INPUT_DIR: {exc}") from exc
        return {**result, "nome_comfyui": synced.name}
    except (RuntimeError, ValueError) as exc:
        raise HTTPException(502 if isinstance(exc, RuntimeError) else 422, str(exc)) from exc


@app.post("/api/generate")
async def generate(request: GenerateRequest) -> dict[str, Any]:
    await _publish_queue({"tipo": "job", "status": "executando", "modo": request.modo,
                          "capitulo": request.capitulo, "cena": request.cena, "take": request.take})
    try:
        return await _generate_impl(request)
    except HTTPException as exc:
        await _publish_queue({"tipo": "job", "status": "erro", "modo": request.modo, "mensagem": str(exc.detail)})
        raise


async def _generate_impl(request: GenerateRequest) -> dict[str, Any]:
    workflow = json.loads(json.dumps(request.workflow))
    bindings = {name: binding.model_dump() for name, binding in request.bindings.items()}
    if request.modo == "i2v" and (
        "first_frame" not in bindings or bindings["first_frame"].get("value") in (None, "")
    ):
        raise HTTPException(422, "Modo I2V exige o mapeamento 'first_frame' com uma imagem inicial.")
    if request.modo == "omni":
        if not {"audio", "total_frames"}.issubset(bindings) or not request.audio_path:
            raise HTTPException(422, "Modo Omni exige os mapeamentos 'audio' e 'total_frames', além de audio_path para calcular os frames.")
        if not any("ref2va" in str(node.get("class_type", "")).lower() for node in workflow.values() if isinstance(node, dict)):
            raise HTTPException(422, "O workflow Omni precisa conter um nó Ref2VA.")
        audio = _stored_path(request.audio_path)
        try:
            estimate = frame_count(await audio_duration(audio), request.fps, request.margem_respiro_s, MAX_FRAMES)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        bindings["audio"]["value"] = bindings["audio"].get("value") or audio.name
        bindings["total_frames"]["value"] = estimate["total_frames"]
        active_slots = {str(reference.get("slot", "")) for reference in request.referencias if isinstance(reference, dict)}
        ref_nodes = [node for node in workflow.values() if isinstance(node, dict)
                     and node.get("class_type") == "MiniMaxH3ReferenceToVideo"]
        for ref_node in ref_nodes:
            inputs = ref_node.setdefault("inputs", {})
            for index in range(9):
                slot = f"@image{index + 1}"
                input_name = f"ref_images.ref_image_{index}"
                if slot not in active_slots:
                    link = inputs.pop(input_name, None)
                    if isinstance(link, list) and link and str(link[0]) in workflow:
                        candidate = workflow[str(link[0])]
                        if isinstance(candidate, dict) and candidate.get("class_type") == "LoadImage":
                            workflow.pop(str(link[0]), None)
    elif "total_frames" in bindings:
        requested_frames = bindings["total_frames"].get("value")
        if isinstance(requested_frames, bool):
            raise HTTPException(422, "A quantidade de frames do I2V precisa ser um inteiro positivo.")
        try:
            requested_frames = int(requested_frames)
        except (TypeError, ValueError) as exc:
            raise HTTPException(422, "A quantidade de frames do I2V precisa ser um inteiro positivo.") from exc
        try:
            bindings["total_frames"]["value"] = align_h3_frames(requested_frames)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
    try:
        comfy.apply_bindings(workflow, bindings)
        _remove_empty_load_images(workflow)
        info = await comfy.object_info()
        comfy.validate_workflow(workflow, info)
        async def report_progress(event: dict[str, Any]) -> None:
            if event.get("type") == "progress":
                data = event.get("data") or {}
                maximum = max(1, int(data.get("max", 1)))
                progress = min(99, round(100 * int(data.get("value", 0)) / maximum))
                await _publish_queue({"tipo": "progresso", "status": "executando", "progresso": progress})

        result = await comfy.submit_and_wait(workflow, on_event=report_progress)
        take_record = None
        video = next((Path(path) for path in result.get("arquivos_persistidos", []) if Path(path).suffix.lower() == ".mp4"), None)
        if video:
            metadata = {"workflow": request.modo, "prompt_original": request.prompt_original,
                        "prompt_usado": request.prompt_usado or request.prompt_original, "seed": request.seed,
                        "fps": request.fps, "total_frames": estimate["total_frames"] if request.modo == "omni" else bindings.get("total_frames", {}).get("value"),
                        "duracao_s": estimate["segundos_totais"] if request.modo == "omni" else None,
                        "resolucao": request.resolucao, "aspect_ratio": request.aspect_ratio,
                        "movimento": request.movimento, "referencias": [ref.model_dump() for ref in request.referencias],
                        "audio_path": Path(request.audio_path).resolve().relative_to(STORAGE_ROOT.resolve()).as_posix() if request.audio_path else None,
                        "provider": "comfyui_local"}
            try:
                take_record = save_take(request.capitulo, request.cena, video, metadata, request.take)
            except FileExistsError as exc:
                raise HTTPException(409, str(exc)) from exc
        await _publish_queue({"tipo": "job", "status": "concluido", "modo": request.modo,
                              "take": take_record})
        return {"status": "concluido", "modo": request.modo,
                **({"calculo_frames": estimate} if request.modo == "omni" else {}),
                **({"take": take_record} if take_record else {}), **result}
    except ComfyUIError as exc:
        raise HTTPException(422 if "Nó " in str(exc) or "workflow" in str(exc) else 502, str(exc)) from exc


async def _publish_queue(message: dict[str, Any]) -> None:
    stale: list[WebSocket] = []
    for socket in tuple(_queue_sockets):
        try:
            await socket.send_json(message)
        except Exception:
            stale.append(socket)
    for socket in stale:
        _queue_sockets.discard(socket)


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
    source = _stored_path(str(STORAGE_ROOT / relative_path))
    return FileResponse(source)


@app.on_event("shutdown")
async def close() -> None:
    # Clientes HTTP são criados por chamada e encerrados no próprio escopo.
    return None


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
    uvicorn.run("main:app", host="0.0.0.0", port=8190, reload=False)
