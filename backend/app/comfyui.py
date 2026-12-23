from __future__ import annotations

import asyncio
import json
import logging
import uuid
from pathlib import Path
from typing import Any, Awaitable, Callable

import httpx
import websockets

from .config import (
    get_comfyui_job_timeout_s,
    get_comfyui_timeout_s,
    get_comfyui_url,
    get_comfyui_ws_url,
    get_storage_root,
)
from .storage import write_atomic

logger = logging.getLogger(__name__)

_job_lock = asyncio.Lock()
_object_info_cache: dict[str, Any] | None = None


class ComfyUIError(RuntimeError):
    pass


class ComfyUIClient:
    def __init__(self, base_url: str | None = None, ws_url: str | None = None) -> None:
        self._base_url = base_url
        self._ws_url = ws_url
        self._active_profile: str | None = None

    @property
    def base_url(self) -> str:
        return (self._base_url or get_comfyui_url()).rstrip("/")

    @property
    def ws_url(self) -> str:
        return (self._ws_url or get_comfyui_ws_url()).rstrip("/")

    async def _get_json(self, route: str) -> dict[str, Any]:
        try:
            async with httpx.AsyncClient(timeout=get_comfyui_timeout_s()) as client:
                response = await client.get(f"{self.base_url}{route}")
                response.raise_for_status()
                return response.json()
        except (httpx.HTTPError, ValueError) as exc:
            raise ComfyUIError(f"Falha ao consultar ComfyUI em {route}: {exc}") from exc

    async def system_stats(self) -> dict[str, Any]:
        return await self._get_json("/system_stats")

    async def object_info(self, refresh: bool = False) -> dict[str, Any]:
        global _object_info_cache
        if refresh or _object_info_cache is None:
            _object_info_cache = await self._get_json("/object_info")
        return _object_info_cache

    def invalidate_cache(self) -> None:
        global _object_info_cache
        _object_info_cache = None

    async def free_memory(self) -> None:
        try:
            async with httpx.AsyncClient(timeout=get_comfyui_timeout_s()) as client:
                response = await client.post(
                    f"{self.base_url}/free",
                    json={"unload_models": True, "free_memory": True},
                )
                response.raise_for_status()
            self._active_profile = None
        except httpx.HTTPError as exc:
            raise ComfyUIError(f"Falha ao liberar VRAM no ComfyUI (/free): {exc}") from exc

    async def interrupt(self) -> None:
        try:
            async with httpx.AsyncClient(timeout=get_comfyui_timeout_s()) as client:
                response = await client.post(f"{self.base_url}/interrupt")
                response.raise_for_status()
        except httpx.HTTPError as exc:
            raise ComfyUIError(f"Falha ao interromper execução no ComfyUI (/interrupt): {exc}") from exc

    @staticmethod
    def validate_workflow(workflow: dict[str, Any], object_info: dict[str, Any]) -> None:
        if not workflow:
            raise ComfyUIError("O workflow está vazio.")
        for node_id, node in workflow.items():
            if not isinstance(node, dict) or not isinstance(node.get("class_type"), str):
                raise ComfyUIError(f"Nó {node_id}: class_type ausente ou inválido.")
            class_type = node["class_type"]
            schema = object_info.get(class_type)
            if schema is None:
                raise ComfyUIError(f"Nó {node_id}: classe '{class_type}' não existe no /object_info do ComfyUI.")
            inputs = node.get("inputs") or {}
            required = (schema.get("input") or {}).get("required") or {}
            missing = [name for name in required if name not in inputs or inputs[name] is None]
            if class_type == "MiniMaxH3MotionContext":
                for name in ("geiru_drop", "hold", "sound_release"):
                    if (name not in inputs or inputs[name] is None) and name not in missing:
                        missing.append(name)
            if missing:
                raise ComfyUIError(
                    f"Nó {node_id} ({class_type}): inputs obrigatórios ausentes: {', '.join(missing)}."
                )
            lower_class = class_type.lower()
            is_video_combine = "video_combine" in lower_class or "videocombine" in lower_class
            if "concat" in lower_class or (is_video_combine and "concat" in str(inputs).lower()):
                raise ComfyUIError(
                    f"Nó {node_id} ({class_type}): concatenação de takes não é permitida no ComfyUI; use ffmpeg no backend."
                )

    async def upload(self, path: Path, subfolder: str = "novelastudio") -> dict[str, Any]:
        try:
            async with httpx.AsyncClient(timeout=get_comfyui_timeout_s()) as client:
                with path.open("rb") as file:
                    response = await client.post(
                        f"{self.base_url}/upload/image",
                        data={"type": "input", "subfolder": subfolder, "overwrite": "true"},
                        files={"image": (path.name, file)},
                    )
                response.raise_for_status()
                return response.json()
        except (httpx.HTTPError, OSError, ValueError) as exc:
            raise ComfyUIError(f"Falha ao enviar '{path.name}' ao ComfyUI: {exc}") from exc

    @staticmethod
    def apply_bindings(workflow: dict[str, Any], bindings: dict[str, dict[str, Any]]) -> None:
        for key, target in bindings.items():
            node_id, input_name = target.get("node_id"), target.get("input_name")
            if node_id not in workflow or not input_name:
                raise ComfyUIError(f"Mapeamento inválido para '{key}': informe node_id existente e input_name.")
            workflow[node_id].setdefault("inputs", {})[input_name] = target.get("value")

    async def submit_and_wait(
        self,
        workflow: dict[str, Any],
        on_event: Callable[[dict[str, Any]], Awaitable[None]] | None = None,
        profile: str | None = None,
    ) -> dict[str, Any]:
        """Fila global sequencial; libera VRAM ao trocar perfil e acompanha progresso por WebSocket."""
        async with _job_lock:
            if profile and self._active_profile and self._active_profile != profile:
                try:
                    await self.free_memory()
                except ComfyUIError as exc:
                    logger.warning("Não foi possível liberar VRAM antes da troca de perfil (%s -> %s): %s",
                                   self._active_profile, profile, exc)
            client_id = str(uuid.uuid4())
            ws_uri = f"{self.ws_url}/ws?clientId={client_id}"
            try:
                async with websockets.connect(
                    ws_uri, open_timeout=get_comfyui_timeout_s(), max_size=8 * 1024 * 1024
                ) as ws:
                    async with httpx.AsyncClient(timeout=get_comfyui_timeout_s()) as client:
                        response = await client.post(
                            f"{self.base_url}/prompt",
                            json={"prompt": workflow, "client_id": client_id},
                        )
                        response.raise_for_status()
                        payload = response.json()
                    prompt_id = payload.get("prompt_id")
                    if not prompt_id:
                        raise ComfyUIError(f"ComfyUI não retornou prompt_id: {payload}")
                    self._active_profile = profile
                    events: list[dict[str, Any]] = []
                    async with asyncio.timeout(get_comfyui_job_timeout_s()):
                        while True:
                            raw = await ws.recv()
                            if not isinstance(raw, str):
                                continue
                            try:
                                event = json.loads(raw)
                            except json.JSONDecodeError:
                                continue
                            data = event.get("data") or {}
                            if data.get("prompt_id") not in (None, prompt_id):
                                continue
                            events.append(event)
                            if on_event is not None:
                                await on_event(event)
                            if event.get("type") == "execution_error":
                                message = str(data.get("exception_message", data))
                                if "out of memory" in message.lower() or "oom" in message.lower():
                                    try:
                                        await self.free_memory()
                                    except ComfyUIError:
                                        pass
                                    raise ComfyUIError(
                                        "Memória de vídeo (VRAM) esgotada na GPU. "
                                        "A VRAM foi liberada; reduza a resolução ou a duração e tente novamente."
                                    )
                                raise ComfyUIError(f"Execução do ComfyUI falhou: {message}")
                            if event.get("type") == "executing" and data.get("node") is None:
                                break
                    history = await self._get_json(f"/history/{prompt_id}")
                    artifacts: list[str] = []
                    entry = history.get(prompt_id, {})
                    output_root = get_storage_root() / "outputs" / prompt_id
                    for node_output in (entry.get("outputs") or {}).values():
                        for category in ("videos", "gifs", "images"):
                            for item in node_output.get(category, []) or []:
                                filename = item.get("filename")
                                if not filename:
                                    continue
                                subfolder = str(item.get("subfolder", ""))
                                media_type = str(item.get("type", "output"))
                                content = await self.download_output(filename, subfolder, media_type)
                                destination = output_root / Path(filename).name
                                write_atomic(destination, content)
                                artifacts.append(str(destination))
                    return {
                        "prompt_id": prompt_id,
                        "events": events,
                        "history": history,
                        "arquivos_persistidos": artifacts,
                    }
            except ComfyUIError:
                raise
            except (httpx.HTTPError, websockets.WebSocketException, asyncio.TimeoutError, OSError) as exc:
                raise ComfyUIError(f"Falha ao executar o workflow no ComfyUI: {exc}") from exc

    async def download_output(self, filename: str, subfolder: str = "", media_type: str = "output") -> bytes:
        try:
            async with httpx.AsyncClient(timeout=get_comfyui_timeout_s()) as client:
                response = await client.get(
                    f"{self.base_url}/view",
                    params={"filename": filename, "subfolder": subfolder, "type": media_type},
                )
                response.raise_for_status()
                return response.content
        except httpx.HTTPError as exc:
            raise ComfyUIError(f"Falha ao baixar saída '{filename}': {exc}") from exc
