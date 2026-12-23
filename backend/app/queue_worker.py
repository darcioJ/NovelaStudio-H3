from __future__ import annotations

import asyncio
import json
import logging
import re
from pathlib import Path
from typing import Any, Awaitable, Callable

from .audio import align_h3_frames, audio_duration, frame_count
from .cloud_adapters import get_cloud_adapter
from .comfyui import ComfyUIClient, ComfyUIError
from .config import get_max_frames, get_storage_root
from .library import (
    create_job,
    get_job,
    next_pending_job,
    recover_interrupted_jobs,
    save_image_frame,
    save_take,
    update_job,
)

logger = logging.getLogger(__name__)


class GenerationError(Exception):
    def __init__(self, message: str, status_code: int = 422) -> None:
        super().__init__(message)
        self.status_code = status_code


def _resolve_stored_path(path_text: str) -> Path:
    root = get_storage_root().resolve()
    candidate = Path(path_text).expanduser()
    if not candidate.is_absolute():
        candidate = root / candidate
    candidate = candidate.resolve()
    try:
        candidate.relative_to(root)
    except ValueError as exc:
        raise GenerationError("O caminho deve estar dentro da pasta de persistência do NovelaStudio.", 400) from exc
    if not candidate.is_file():
        raise GenerationError("Arquivo não encontrado na pasta de persistência.", 404)
    return candidate


def remove_empty_load_images(workflow: dict[str, Any]) -> None:
    """Remove nós LoadImage vazios e desconecta suas referências opcionais."""
    empty_ids: set[str] = set()
    for node_id, node in list(workflow.items()):
        if not isinstance(node, dict) or node.get("class_type") != "LoadImage":
            continue
        image = (node.get("inputs") or {}).get("image")
        if image is None or (isinstance(image, str) and not image.strip()):
            empty_ids.add(str(node_id))
    if not empty_ids:
        return
    for node in list(workflow.values()):
        if not isinstance(node, dict):
            continue
        inputs = node.get("inputs") or {}
        for input_name, value in list(inputs.items()):
            if isinstance(value, list) and len(value) >= 2 and str(value[0]) in empty_ids:
                if node.get("class_type") == "MiniMaxH3ImageToVideo" and input_name == "first_frame":
                    raise GenerationError("O nó first_frame está ligado a um LoadImage vazio; envie uma imagem inicial.", 422)
                inputs.pop(input_name, None)
    for node_id in empty_ids:
        workflow.pop(node_id, None)


def remove_empty_load_audios(workflow: dict[str, Any]) -> None:
    """Remove nós LoadAudio vazios e desconecta suas referências opcionais."""
    empty_ids: set[str] = set()
    for node_id, node in list(workflow.items()):
        if not isinstance(node, dict) or node.get("class_type") != "LoadAudio":
            continue
        audio = (node.get("inputs") or {}).get("audio")
        if audio is None or (isinstance(audio, str) and not audio.strip()):
            empty_ids.add(str(node_id))
    if not empty_ids:
        return
    for node in list(workflow.values()):
        if not isinstance(node, dict):
            continue
        inputs = node.get("inputs") or {}
        for input_name, value in list(inputs.items()):
            if isinstance(value, list) and len(value) >= 2 and str(value[0]) in empty_ids:
                inputs.pop(input_name, None)
    for node_id in empty_ids:
        workflow.pop(node_id, None)


def _normalize_references(raw_refs: list[Any]) -> list[dict[str, Any]]:
    normalized: list[dict[str, Any]] = []
    for ref in raw_refs:
        if hasattr(ref, "model_dump"):
            normalized.append(ref.model_dump())
        elif isinstance(ref, dict):
            normalized.append(dict(ref))
    return normalized


async def _execute_cloud(
    payload: dict[str, Any],
    on_progress: Callable[[int, str | None], Awaitable[None]] | None = None,
) -> dict[str, Any]:
    provider = str(payload.get("provider", "wan3"))
    adapter = get_cloud_adapter(provider)
    if not adapter.is_configured():
        raise GenerationError(
            f"Provedor cloud '{provider}' não está configurado. Cadastre a chave em Configurações.",
            422,
        )
    if on_progress:
        await on_progress(10, f"Enviando take para {provider}...")
    external_id = await adapter.submit(payload)
    status = await adapter.poll_status(external_id)
    for _ in range(180):
        if status.status == "concluido":
            break
        if status.status == "erro":
            raise GenerationError(f"Provedor {provider} falhou: {status.error or 'erro desconhecido'}", 502)
        if on_progress:
            await on_progress(min(90, max(15, status.progress)), f"Renderizando em {provider}...")
        await asyncio.sleep(2)
        status = await adapter.poll_status(external_id)
    if status.status != "concluido":
        raise GenerationError(f"Tempo esgotado aguardando resposta de {provider}.", 504)

    temp_dest = get_storage_root() / "outputs" / f"{provider}_{external_id}.mp4"
    await adapter.download_result(external_id, temp_dest, result_url=status.result_url)
    metadata = {
        "workflow": payload.get("modo", "i2v"),
        "prompt_original": payload.get("prompt_original", ""),
        "prompt_usado": payload.get("prompt_usado") or payload.get("prompt_original", ""),
        "seed": payload.get("seed"),
        "fps": payload.get("fps", 24),
        "total_frames": None,
        "duracao_s": None,
        "resolucao": payload.get("resolucao", "720p"),
        "aspect_ratio": payload.get("aspect_ratio", "16:9"),
        "movimento": payload.get("movimento", "medio"),
        "referencias": _normalize_references(payload.get("referencias") or []),
        "audio_path": None,
        "provider": provider,
        "external_job_id": external_id,
    }
    take_record = save_take(
        int(payload.get("capitulo", 1)),
        int(payload.get("cena", 1)),
        temp_dest,
        metadata,
        payload.get("take"),
    )
    return {"status": "concluido", "modo": payload.get("modo", "i2v"), "provider": provider, "take": take_record}


async def execute_generation(
    payload: dict[str, Any],
    comfy: ComfyUIClient,
    on_progress: Callable[[int, str | None], Awaitable[None]] | None = None,
) -> dict[str, Any]:
    provider = str(payload.get("provider") or "comfyui_local")
    if provider != "comfyui_local":
        return await _execute_cloud(payload, on_progress=on_progress)

    modo = str(payload.get("modo", "i2v"))
    workflow = json.loads(json.dumps(payload.get("workflow") or {}))
    raw_bindings = payload.get("bindings") or {}
    bindings: dict[str, dict[str, Any]] = {}
    for name, binding in raw_bindings.items():
        bindings[name] = binding.model_dump() if hasattr(binding, "model_dump") else dict(binding)

    refs = _normalize_references(payload.get("referencias") or [])
    fps = float(payload.get("fps", 24))
    breathing_room = float(payload.get("margem_respiro_s", 1.5))
    audio_path_raw = payload.get("audio_path")
    estimate: dict[str, float | int] | None = None

    if modo == "i2v" and (
        "first_frame" not in bindings or bindings["first_frame"].get("value") in (None, "")
    ):
        raise GenerationError("Modo I2V exige o mapeamento 'first_frame' com uma imagem inicial.", 422)

    if modo == "omni":
        if not any(
            "ref2va" in str(node.get("class_type", "")).lower() or node.get("class_type") == "MiniMaxH3ReferenceToVideo"
            for node in workflow.values()
            if isinstance(node, dict)
        ):
            raise GenerationError("O workflow Omni precisa conter um nó Ref2VA.", 422)

        prompt_text = str(payload.get("prompt_usado") or payload.get("prompt_original") or "").strip()
        if not (prompt_text or refs or audio_path_raw):
            raise GenerationError("Informe um prompt, uma referência visual ou um áudio para gerar no Modo Omni.", 422)

        if audio_path_raw:
            audio = _resolve_stored_path(str(audio_path_raw))
            try:
                estimate = frame_count(await audio_duration(audio), fps, breathing_room, get_max_frames())
            except ValueError as exc:
                raise GenerationError(str(exc), 422) from exc
            if "audio" in bindings:
                bindings["audio"]["value"] = bindings["audio"].get("value") or audio.name
        else:
            bindings.pop("audio", None)

        use_audio_duration = bool(payload.get("usar_duracao_audio", True))
        if estimate is not None and use_audio_duration:
            target_frames = int(estimate["total_frames"])
        else:
            duracao_manual = payload.get("duracao_s")
            raw_total = bindings.get("total_frames", {}).get("value")
            if duracao_manual is not None:
                try:
                    duracao_val = float(duracao_manual)
                    if duracao_val <= 0:
                        raise ValueError("A duração precisa ser maior que zero.")
                    raw_frames = round(fps * duracao_val) + 1
                except (TypeError, ValueError) as exc:
                    raise GenerationError(str(exc), 422) from exc
            elif raw_total not in (None, "") and not isinstance(raw_total, bool):
                try:
                    raw_frames = int(raw_total)
                except (TypeError, ValueError) as exc:
                    raise GenerationError("A quantidade de frames precisa ser um inteiro positivo.", 422) from exc
            else:
                raw_frames = round(fps * 5.0) + 1

            try:
                target_frames = align_h3_frames(raw_frames)
            except ValueError as exc:
                raise GenerationError(str(exc), 422) from exc
            max_frames = get_max_frames()
            if raw_frames > max_frames or target_frames > max_frames:
                raise GenerationError(
                    f"Duração solicitada resultou em {raw_frames} frames (alinhado: {target_frames}), "
                    f"acima do limite seguro de {max_frames}. Reduza a duração.",
                    422,
                )

        if "total_frames" in bindings:
            bindings["total_frames"]["value"] = target_frames
    elif modo in {"i2v", "t2v"} and "total_frames" in bindings:
        requested_frames = bindings["total_frames"].get("value")
        if isinstance(requested_frames, bool):
            raise GenerationError("A quantidade de frames precisa ser um inteiro positivo.", 422)
        try:
            requested_frames = int(requested_frames)
            bindings["total_frames"]["value"] = align_h3_frames(requested_frames)
        except (TypeError, ValueError) as exc:
            raise GenerationError(str(exc), 422) from exc

    # Descarta bindings opcionais vazios para que nós LoadImage/LoadAudio sejam podados de forma limpa.
    optional_keys = {"audio", "last_frame", *(f"image{i}" for i in range(1, 10))}
    for key in list(bindings.keys()):
        if key in optional_keys and bindings[key].get("value") in (None, ""):
            bindings.pop(key, None)

    profile_map = {
        "i2v": "h3_i2v",
        "omni": "h3_omni",
        "t2v": "h3_t2v",
        "image": "image_flux",
    }
    try:
        if modo in {"omni", "i2v"} and "prompt" in bindings:
            prompt_binding = bindings["prompt"]
            prompt_value = prompt_binding.get("value")
            if isinstance(prompt_value, str):
                if modo == "omni":
                    prompt_binding["value"] = re.sub(r"@image([1-9])\b", r"<Picture \1>", prompt_value)
                else:
                    prompt_binding["value"] = re.sub(
                        r"@image([1-9])\b",
                        lambda match: "the supplied first frame" if match.group(1) == "1" else "the supplied last frame" if match.group(1) == "2" else "the supplied frame",
                        prompt_value,
                    )
        comfy.apply_bindings(workflow, bindings)
        if modo != "image":
            remove_empty_load_images(workflow)
            remove_empty_load_audios(workflow)
        info = await comfy.object_info()
        comfy.validate_workflow(workflow, info)

        async def handle_event(event: dict[str, Any]) -> None:
            if event.get("type") == "progress" and on_progress is not None:
                data = event.get("data") or {}
                maximum = max(1, int(data.get("max", 1)))
                progress = min(99, round(100 * int(data.get("value", 0)) / maximum))
                await on_progress(progress, None)

        result = await comfy.submit_and_wait(workflow, on_event=handle_event, profile=profile_map.get(modo))
        storage_root = get_storage_root().resolve()
        capitulo = int(payload.get("capitulo", 1))
        cena = int(payload.get("cena", 1))

        if modo == "image":
            image_file = next(
                (Path(p) for p in result.get("arquivos_persistidos", []) if Path(p).suffix.lower() in {".png", ".jpg", ".jpeg", ".webp"}),
                None,
            )
            image_record = None
            if image_file:
                image_record = save_image_frame(
                    capitulo,
                    cena,
                    image_file,
                    {
                        "prompt_original": payload.get("prompt_original", ""),
                        "prompt_usado": payload.get("prompt_usado") or payload.get("prompt_original", ""),
                        "seed": payload.get("seed"),
                        "resolucao": payload.get("resolucao", "720p"),
                        "aspect_ratio": payload.get("aspect_ratio", "16:9"),
                        "provider": "comfyui_local",
                    },
                )
            return {
                "status": "concluido",
                "modo": modo,
                "provider": "comfyui_local",
                **({"imagem": image_record} if image_record else {}),
                **result,
            }

        take_record = None
        video = next(
            (Path(p) for p in result.get("arquivos_persistidos", []) if Path(p).suffix.lower() == ".mp4"),
            None,
        )
        if video:
            rel_audio = None
            if audio_path_raw:
                try:
                    rel_audio = _resolve_stored_path(str(audio_path_raw)).relative_to(storage_root).as_posix()
                except GenerationError:
                    rel_audio = str(audio_path_raw)
            metadata = {
                "workflow": modo,
                "prompt_original": payload.get("prompt_original", ""),
                "prompt_usado": payload.get("prompt_usado") or payload.get("prompt_original", ""),
                "seed": payload.get("seed"),
                "fps": fps,
                "total_frames": estimate["total_frames"] if estimate else bindings.get("total_frames", {}).get("value"),
                "duracao_s": estimate["segundos_totais"] if estimate else None,
                "resolucao": payload.get("resolucao", "720p"),
                "aspect_ratio": payload.get("aspect_ratio", "16:9"),
                "movimento": payload.get("movimento", "medio"),
                "referencias": refs,
                "audio_path": rel_audio,
                "provider": "comfyui_local",
            }
            try:
                take_record = save_take(capitulo, cena, video, metadata, payload.get("take"))
            except FileExistsError as exc:
                raise GenerationError(str(exc), 409) from exc

        return {
            "status": "concluido",
            "modo": modo,
            "provider": "comfyui_local",
            **({"calculo_frames": estimate} if estimate else {}),
            **({"take": take_record} if take_record else {}),
            **result,
        }
    except ComfyUIError as exc:
        msg = str(exc)
        code = 422 if ("Nó " in msg or "workflow" in msg or "Mapeamento" in msg) else 502
        raise GenerationError(msg, code) from exc


class QueueManager:
    """Orquestrador FIFO estritamente sequencial (1 job por vez) com persistência SQLite."""

    def __init__(
        self,
        comfy: ComfyUIClient,
        broadcast: Callable[[dict[str, Any]], Awaitable[None]],
    ) -> None:
        self.comfy = comfy
        self.broadcast = broadcast
        self._wakeup = asyncio.Event()
        self._task: asyncio.Task[None] | None = None
        self._stopping = False
        self._active_job_id: str | None = None

    def start(self) -> None:
        if self._task is not None and not self._task.done():
            return
        self._stopping = False
        recovered = recover_interrupted_jobs()
        if recovered:
            logger.info("Jobs interrompidos recuperados no boot: %s", recovered)
        self._task = asyncio.create_task(self._run_loop(), name="novela-queue-worker")
        self._wakeup.set()

    async def stop(self) -> None:
        self._stopping = True
        self._wakeup.set()
        if self._task is not None:
            self._task.cancel()
            try:
                await self._task
            except asyncio.CancelledError:
                pass
            self._task = None

    async def enqueue(self, payload: dict[str, Any]) -> dict[str, Any]:
        modo = str(payload.get("modo", "i2v"))
        provider = str(payload.get("provider", "comfyui_local"))
        default_titles = {
            "i2v": "Take I2V · Primeiro Frame",
            "omni": "Take Omni · Ref2VA",
            "t2v": "Take Texto → Vídeo",
            "image": "Imagem auxiliar · P-H3-Image",
        }
        titulo = str(payload.get("titulo") or default_titles.get(modo, "Take"))
        job = create_job(modo, titulo, payload, provider=provider)
        await self.broadcast(
            {
                "tipo": "job",
                "job_id": job["id"],
                "status": "pendente",
                "modo": modo,
                "titulo": titulo,
                "progresso": 0,
                "capitulo": job["capitulo"],
                "cena": job["cena"],
            }
        )
        self._wakeup.set()
        return job

    async def enqueue_batch(self, payload: dict[str, Any], variacoes: int = 1) -> list[dict[str, Any]]:
        count = max(1, min(4, int(variacoes)))
        base_seed = payload.get("seed")
        if base_seed is None:
            base_seed = 42
        jobs: list[dict[str, Any]] = []
        base_title = str(payload.get("titulo") or "")
        for idx in range(count):
            clone = json.loads(json.dumps(payload))
            if count > 1:
                next_seed = int(base_seed) + idx
                clone["seed"] = next_seed
                if isinstance(clone.get("bindings"), dict) and "seed" in clone["bindings"]:
                    clone["bindings"]["seed"]["value"] = next_seed
                suffix = f" (var. {idx + 1}/{count})"
                clone["titulo"] = f"{base_title}{suffix}" if base_title else None
            jobs.append(await self.enqueue(clone))
        return jobs

    async def retry(self, job_id: str) -> dict[str, Any]:
        job = get_job(job_id)
        if not job:
            raise GenerationError("Job não encontrado na fila.", 404)
        if job["status"] not in {"erro", "cancelado"}:
            raise GenerationError("Apenas jobs com erro ou cancelados podem ser re-enfileirados.", 422)
        payload = json.loads(json.dumps(job["payload"]))
        title = str(job.get("titulo") or "Take")
        if "(retry)" not in title:
            payload["titulo"] = f"{title} (retry)"
        return await self.enqueue(payload)

    async def cancel(self, job_id: str) -> dict[str, Any]:
        job = get_job(job_id)
        if not job:
            raise GenerationError("Job não encontrado na fila.", 404)
        if job["status"] == "pendente":
            updated = update_job(job_id, status="cancelado", mensagem="Cancelado pelo usuário.")
            await self.broadcast(
                {
                    "tipo": "job",
                    "job_id": job_id,
                    "status": "cancelado",
                    "mensagem": "Cancelado pelo usuário.",
                }
            )
            return updated or job
        if job["status"] == "executando" and self._active_job_id == job_id:
            try:
                if job.get("provider") == "comfyui_local":
                    await self.comfy.interrupt()
            except ComfyUIError as exc:
                logger.warning("Falha ao interromper ComfyUI para job %s: %s", job_id, exc)
            updated = update_job(job_id, status="cancelado", mensagem="Interrupção solicitada pelo usuário.")
            await self.broadcast(
                {
                    "tipo": "job",
                    "job_id": job_id,
                    "status": "cancelado",
                    "mensagem": "Interrupção solicitada pelo usuário.",
                }
            )
            return updated or job
        return job

    async def _run_loop(self) -> None:
        while not self._stopping:
            job = next_pending_job()
            if job is None:
                self._wakeup.clear()
                await self._wakeup.wait()
                continue
            await self._process_job(job)

    async def _process_job(self, job: dict[str, Any]) -> None:
        job_id = job["id"]
        self._active_job_id = job_id
        update_job(job_id, status="executando", progresso=5, mensagem=None)
        await self.broadcast(
            {
                "tipo": "job",
                "job_id": job_id,
                "status": "executando",
                "modo": job["modo"],
                "titulo": job["titulo"],
                "progresso": 5,
            }
        )

        async def report(progress: int, message: str | None) -> None:
            update_job(job_id, progresso=progress, mensagem=message)
            await self.broadcast(
                {
                    "tipo": "progresso",
                    "job_id": job_id,
                    "status": "executando",
                    "progresso": progress,
                    **({"mensagem": message} if message else {}),
                }
            )

        try:
            result = await execute_generation(job["payload"], self.comfy, on_progress=report)
            current = get_job(job_id)
            if current and current["status"] == "cancelado":
                return
            summary = {
                "status": result.get("status"),
                "modo": result.get("modo"),
                "provider": result.get("provider"),
                "take": result.get("take"),
                "imagem": result.get("imagem"),
                "calculo_frames": result.get("calculo_frames"),
            }
            update_job(job_id, status="concluido", progresso=100, result=summary)
            await self.broadcast(
                {
                    "tipo": "job",
                    "job_id": job_id,
                    "status": "concluido",
                    "modo": job["modo"],
                    "progresso": 100,
                    "take": result.get("take"),
                    "imagem": result.get("imagem"),
                }
            )
        except Exception as exc:
            message = str(exc)
            logger.warning("Job %s falhou: %s", job_id, message)
            current = get_job(job_id)
            if not current or current["status"] != "cancelado":
                update_job(job_id, status="erro", mensagem=message)
                await self.broadcast(
                    {
                        "tipo": "job",
                        "job_id": job_id,
                        "status": "erro",
                        "modo": job["modo"],
                        "mensagem": message,
                    }
                )
        finally:
            self._active_job_id = None
