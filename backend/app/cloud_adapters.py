from __future__ import annotations

import os
from abc import ABC, abstractmethod
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import httpx

from .storage import write_atomic


@dataclass
class CloudJobStatus:
    external_job_id: str
    status: str  # "pendente" | "executando" | "concluido" | "erro"
    progress: int = 0
    error: str | None = None
    result_url: str | None = None


class CloudVideoAdapter(ABC):
    """Contrato modular para fallback opcional de geração de vídeo em nuvem."""

    provider_name: str

    @abstractmethod
    def is_configured(self) -> bool:
        raise NotImplementedError

    @abstractmethod
    async def submit(self, take_request: dict[str, Any]) -> str:
        raise NotImplementedError

    @abstractmethod
    async def poll_status(self, external_job_id: str) -> CloudJobStatus:
        raise NotImplementedError

    @abstractmethod
    async def download_result(self, external_job_id: str, dest_path: Path, result_url: str | None = None) -> Path:
        raise NotImplementedError


class _RestCloudAdapter(CloudVideoAdapter):
    env_key_name: str
    env_url_name: str
    default_base_url: str

    def _api_key(self) -> str | None:
        from .integrations import api_key

        return api_key(self.env_key_name)

    def _base_url(self) -> str:
        return os.getenv(self.env_url_name, self.default_base_url).rstrip("/")

    def is_configured(self) -> bool:
        return bool(self._api_key())

    def _headers(self) -> dict[str, str]:
        key = self._api_key()
        if not key:
            raise RuntimeError(f"Configure {self.env_key_name} para usar o provedor {self.provider_name}.")
        return {"Authorization": f"Bearer {key}", "Content-Type": "application/json"}

    async def submit(self, take_request: dict[str, Any]) -> str:
        payload = {
            "prompt": take_request.get("prompt_usado") or take_request.get("prompt_original") or "",
            "aspect_ratio": take_request.get("aspect_ratio", "16:9"),
            "resolution": take_request.get("resolucao", "720p"),
            "seed": take_request.get("seed"),
            "mode": take_request.get("modo", "i2v"),
        }
        async with httpx.AsyncClient(timeout=60) as client:
            response = await client.post(f"{self._base_url()}/jobs", headers=self._headers(), json=payload)
            response.raise_for_status()
            data = response.json()
        job_id = str(data.get("job_id") or data.get("id") or "")
        if not job_id:
            raise RuntimeError(f"Provedor {self.provider_name} não retornou identificador de job.")
        return job_id

    async def poll_status(self, external_job_id: str) -> CloudJobStatus:
        async with httpx.AsyncClient(timeout=30) as client:
            response = await client.get(f"{self._base_url()}/jobs/{external_job_id}", headers=self._headers())
            response.raise_for_status()
            data = response.json()
        raw_status = str(data.get("status", "executando")).lower()
        if raw_status in {"succeeded", "completed", "done", "concluido"}:
            status = "concluido"
        elif raw_status in {"failed", "error", "cancelled", "erro"}:
            status = "erro"
        elif raw_status in {"queued", "pending", "pendente"}:
            status = "pendente"
        else:
            status = "executando"
        return CloudJobStatus(
            external_job_id=external_job_id,
            status=status,
            progress=int(data.get("progress", 0)),
            error=data.get("error"),
            result_url=data.get("result_url") or data.get("video_url"),
        )

    async def download_result(self, external_job_id: str, dest_path: Path, result_url: str | None = None) -> Path:
        url = result_url or f"{self._base_url()}/jobs/{external_job_id}/result"
        headers = {} if result_url else self._headers()
        async with httpx.AsyncClient(timeout=180) as client:
            response = await client.get(url, headers=headers)
            response.raise_for_status()
            write_atomic(dest_path, response.content)
        return dest_path


class Wan3Adapter(_RestCloudAdapter):
    provider_name = "wan3"
    env_key_name = "WAN3_API_KEY"
    env_url_name = "WAN3_API_URL"
    default_base_url = "https://api.wan3.example/v1"


class KlingAdapter(_RestCloudAdapter):
    provider_name = "kling"
    env_key_name = "KLING_API_KEY"
    env_url_name = "KLING_API_URL"
    default_base_url = "https://api.kling.example/v1"


_ADAPTERS: dict[str, CloudVideoAdapter] = {
    "wan3": Wan3Adapter(),
    "kling": KlingAdapter(),
}


def get_cloud_adapter(provider: str) -> CloudVideoAdapter:
    adapter = _ADAPTERS.get(provider)
    if adapter is None:
        raise ValueError(f"Provedor cloud desconhecido: {provider}. Use 'wan3' ou 'kling'.")
    return adapter


def cloud_providers_status() -> dict[str, dict[str, Any]]:
    return {
        name: {"configured": adapter.is_configured()}
        for name, adapter in _ADAPTERS.items()
    }
