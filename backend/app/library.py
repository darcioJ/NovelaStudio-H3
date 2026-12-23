from __future__ import annotations

import json
import os
import re
import shutil
import sqlite3
import threading
import unicodedata
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from uuid import uuid4

from .config import (
    get_db_local_path,
    get_default_breathing_room_s,
    get_default_fps,
    get_storage_root,
)
from .storage import write_atomic

_lock = threading.RLock()


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _drive_db_path() -> Path:
    path = get_storage_root() / "DB" / "novelastudio.db"
    path.parent.mkdir(parents=True, exist_ok=True)
    return path


def _settings_path() -> Path:
    return get_storage_root() / "Config" / "settings.json"


def _connect() -> sqlite3.Connection:
    conn = sqlite3.connect(get_db_local_path(), timeout=30)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=DELETE")
    conn.execute("PRAGMA busy_timeout=30000")
    return conn


def _backup() -> None:
    """Copia SQLite local para o Drive via backup API e rename atômico."""
    local_db = get_db_local_path()
    drive_db = _drive_db_path()
    if local_db.resolve() == drive_db.resolve():
        return
    temp = drive_db.with_name(f".{drive_db.name}.{uuid4().hex}.tmp")
    source = sqlite3.connect(local_db, timeout=30)
    destination = sqlite3.connect(temp, timeout=30)
    try:
        source.backup(destination)
        destination.commit()
    finally:
        destination.close()
        source.close()
    os.replace(temp, drive_db)


def initialize() -> None:
    with _lock:
        local_db = get_db_local_path()
        drive_db = _drive_db_path()
        if not local_db.exists() and drive_db.exists():
            shutil.copy2(drive_db, local_db)
        with closing(_connect()) as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS characters (
                    id TEXT PRIMARY KEY,
                    slug TEXT UNIQUE NOT NULL,
                    nome TEXT NOT NULL,
                    prompt_ancora_en TEXT NOT NULL,
                    elevenlabs_voice_id TEXT,
                    fotos_json TEXT NOT NULL DEFAULT '{}',
                    criado_em TEXT NOT NULL,
                    atualizado_em TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS locations (
                    id TEXT PRIMARY KEY,
                    slug TEXT UNIQUE NOT NULL,
                    nome TEXT NOT NULL,
                    prompt_ancora_en TEXT NOT NULL,
                    fotos_json TEXT NOT NULL DEFAULT '[]',
                    criado_em TEXT NOT NULL,
                    atualizado_em TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS assets (
                    id TEXT PRIMARY KEY,
                    nome TEXT NOT NULL,
                    tipo TEXT NOT NULL,
                    relative_path TEXT NOT NULL,
                    mime_type TEXT NOT NULL,
                    tamanho_bytes INTEGER NOT NULL,
                    comfy_name TEXT,
                    descricao TEXT NOT NULL DEFAULT '',
                    criado_em TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS takes (
                    id TEXT PRIMARY KEY,
                    capitulo INTEGER NOT NULL,
                    cena INTEGER NOT NULL,
                    take INTEGER NOT NULL,
                    output_video_path TEXT NOT NULL,
                    metadata_json TEXT NOT NULL,
                    criado_em TEXT NOT NULL,
                    UNIQUE(capitulo, cena, take)
                );
                CREATE TABLE IF NOT EXISTS queue_jobs (
                    id TEXT PRIMARY KEY,
                    status TEXT NOT NULL,
                    modo TEXT NOT NULL,
                    provider TEXT NOT NULL DEFAULT 'comfyui_local',
                    titulo TEXT NOT NULL,
                    progresso INTEGER NOT NULL DEFAULT 0,
                    prioridade INTEGER NOT NULL DEFAULT 0,
                    mensagem TEXT,
                    payload_json TEXT NOT NULL,
                    result_json TEXT,
                    criado_em TEXT NOT NULL,
                    atualizado_em TEXT NOT NULL
                );
                """
            )
            cols = {row["name"] for row in conn.execute("PRAGMA table_info(queue_jobs)").fetchall()}
            if "prioridade" not in cols:
                conn.execute("ALTER TABLE queue_jobs ADD COLUMN prioridade INTEGER NOT NULL DEFAULT 0")
            conn.commit()
        _backup()


def _decode_entity(row: sqlite3.Row | None, photos_field: str = "fotos_json") -> dict[str, Any] | None:
    if row is None:
        return None
    item = dict(row)
    item["fotos"] = json.loads(item.pop(photos_field))
    return item


def _decode_job(row: sqlite3.Row | None) -> dict[str, Any] | None:
    if row is None:
        return None
    item = dict(row)
    payload = json.loads(item.pop("payload_json"))
    result_raw = item.pop("result_json", None)
    result = json.loads(result_raw) if result_raw else None
    item["capitulo"] = payload.get("capitulo", 1)
    item["cena"] = payload.get("cena", 1)
    item["take_numero"] = payload.get("take")
    item["seed"] = payload.get("seed")
    item["payload"] = payload
    item["result"] = result
    item["take"] = (result or {}).get("take")
    item["imagem"] = (result or {}).get("imagem")
    return item


def list_entities(kind: str) -> list[dict[str, Any]]:
    table = "characters" if kind == "character" else "locations"
    with _lock, closing(_connect()) as conn:
        rows = conn.execute(f"SELECT * FROM {table} ORDER BY nome COLLATE NOCASE").fetchall()
        return [item for row in rows if (item := _decode_entity(row)) is not None]


def get_entity(kind: str, entity_id: str) -> dict[str, Any] | None:
    table = "characters" if kind == "character" else "locations"
    with _lock, closing(_connect()) as conn:
        return _decode_entity(
            conn.execute(f"SELECT * FROM {table} WHERE id=? OR slug=?", (entity_id, entity_id)).fetchone()
        )


def list_assets() -> list[dict[str, Any]]:
    with _lock, closing(_connect()) as conn:
        rows = conn.execute("SELECT * FROM assets ORDER BY criado_em DESC, nome COLLATE NOCASE").fetchall()
        return [dict(row) for row in rows]


def get_asset(asset_id: str) -> dict[str, Any] | None:
    with _lock, closing(_connect()) as conn:
        row = conn.execute("SELECT * FROM assets WHERE id=?", (asset_id,)).fetchone()
        return dict(row) if row else None


def save_asset(
    nome: str,
    tipo: str,
    relative_path: str,
    mime_type: str,
    tamanho_bytes: int,
    comfy_name: str | None = None,
    descricao: str = "",
) -> dict[str, Any]:
    asset_id = str(uuid4())
    created = now_iso()
    with _lock:
        with closing(_connect()) as conn:
            conn.execute(
                "INSERT INTO assets(id,nome,tipo,relative_path,mime_type,tamanho_bytes,comfy_name,descricao,criado_em) VALUES(?,?,?,?,?,?,?,?,?)",
                (asset_id, nome, tipo, relative_path, mime_type, tamanho_bytes, comfy_name, descricao, created),
            )
            conn.commit()
        _backup()
    return get_asset(asset_id) or {}


def delete_asset(asset_id: str) -> bool:
    storage = get_storage_root().resolve()
    with _lock:
        with closing(_connect()) as conn:
            row = conn.execute("SELECT relative_path FROM assets WHERE id=?", (asset_id,)).fetchone()
            if not row:
                return False
            candidate = (storage / row["relative_path"]).resolve()
            try:
                candidate.relative_to(storage)
            except ValueError:
                return False
            conn.execute("DELETE FROM assets WHERE id=?", (asset_id,))
            conn.commit()
        candidate.unlink(missing_ok=True)
        _backup()
        return True


def _slug(value: str) -> str:
    normalized = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", normalized).strip("-") or "item"


def save_entity(
    kind: str,
    entity_id: str | None,
    nome: str,
    prompt_ancora_en: str,
    voice_id: str | None = None,
    fotos: dict[str, str] | list[str] | None = None,
) -> dict[str, Any]:
    key = entity_id or str(uuid4())
    existing = get_entity(kind, key)
    slug = existing["slug"] if existing else f"{_slug(nome)}-{key[:8]}"
    now = now_iso()
    prev_photos = existing["fotos"] if existing else ({} if kind == "character" else [])
    photo_data = fotos if fotos is not None else prev_photos
    with _lock:
        with closing(_connect()) as conn:
            if kind == "character":
                conn.execute(
                    """
                    INSERT INTO characters(id,slug,nome,prompt_ancora_en,elevenlabs_voice_id,fotos_json,criado_em,atualizado_em)
                    VALUES(?,?,?,?,?,?,?,?)
                    ON CONFLICT(id) DO UPDATE SET
                        nome=excluded.nome,
                        prompt_ancora_en=excluded.prompt_ancora_en,
                        elevenlabs_voice_id=excluded.elevenlabs_voice_id,
                        fotos_json=excluded.fotos_json,
                        atualizado_em=excluded.atualizado_em
                    """,
                    (
                        key,
                        slug,
                        nome,
                        prompt_ancora_en,
                        voice_id,
                        json.dumps(photo_data, ensure_ascii=False),
                        existing["criado_em"] if existing else now,
                        now,
                    ),
                )
            else:
                conn.execute(
                    """
                    INSERT INTO locations(id,slug,nome,prompt_ancora_en,fotos_json,criado_em,atualizado_em)
                    VALUES(?,?,?,?,?,?,?)
                    ON CONFLICT(id) DO UPDATE SET
                        nome=excluded.nome,
                        prompt_ancora_en=excluded.prompt_ancora_en,
                        fotos_json=excluded.fotos_json,
                        atualizado_em=excluded.atualizado_em
                    """,
                    (
                        key,
                        slug,
                        nome,
                        prompt_ancora_en,
                        json.dumps(photo_data, ensure_ascii=False),
                        existing["criado_em"] if existing else now,
                        now,
                    ),
                )
            conn.commit()
        _backup()
    return get_entity(kind, key) or {}


def delete_entity(kind: str, entity_id: str) -> bool:
    table = "characters" if kind == "character" else "locations"
    with _lock:
        with closing(_connect()) as conn:
            cursor = conn.execute(f"DELETE FROM {table} WHERE id=? OR slug=?", (entity_id, entity_id))
            conn.commit()
            removed = bool(cursor.rowcount)
        if removed:
            _backup()
        return removed


def list_takes() -> list[dict[str, Any]]:
    with _lock, closing(_connect()) as conn:
        rows = conn.execute("SELECT metadata_json FROM takes ORDER BY capitulo DESC, cena DESC, take DESC").fetchall()
        return [json.loads(row["metadata_json"]) for row in rows]


def list_scene_takes(capitulo: int, cena: int, only_approved: bool = False) -> list[dict[str, Any]]:
    with _lock, closing(_connect()) as conn:
        rows = conn.execute(
            "SELECT metadata_json FROM takes WHERE capitulo=? AND cena=? ORDER BY take ASC",
            (capitulo, cena),
        ).fetchall()
        items = [json.loads(row["metadata_json"]) for row in rows]
        return [item for item in items if item.get("aprovado")] if only_approved else items


def list_chapter_takes(capitulo: int, only_approved: bool = False) -> list[dict[str, Any]]:
    with _lock, closing(_connect()) as conn:
        rows = conn.execute(
            "SELECT metadata_json FROM takes WHERE capitulo=? ORDER BY cena ASC, take ASC",
            (capitulo,),
        ).fetchall()
        items = [json.loads(row["metadata_json"]) for row in rows]
        return [item for item in items if item.get("aprovado")] if only_approved else items


def get_take(take_id: str) -> dict[str, Any] | None:
    with _lock, closing(_connect()) as conn:
        row = conn.execute("SELECT metadata_json FROM takes WHERE id=?", (take_id,)).fetchone()
        return json.loads(row["metadata_json"]) if row else None


def update_take_meta(
    take_id: str,
    *,
    aprovado: bool | None = None,
    nota: str | None = None,
) -> dict[str, Any] | None:
    storage = get_storage_root()
    with _lock:
        with closing(_connect()) as conn:
            row = conn.execute("SELECT output_video_path, metadata_json FROM takes WHERE id=?", (take_id,)).fetchone()
            if not row:
                return None
            record = json.loads(row["metadata_json"])
            if aprovado is not None:
                record["aprovado"] = bool(aprovado)
            if nota is not None:
                record["nota"] = nota.strip() or None
            conn.execute(
                "UPDATE takes SET metadata_json=? WHERE id=?",
                (json.dumps(record, ensure_ascii=False), take_id),
            )
            conn.commit()
        sidecar = (storage / row["output_video_path"]).with_suffix(".json")
        if sidecar.parent.is_dir():
            write_atomic(sidecar, json.dumps(record, ensure_ascii=False, indent=2).encode("utf-8"))
        _backup()
        return record


def delete_take(take_id: str) -> bool:
    storage = get_storage_root().resolve()
    with _lock:
        with closing(_connect()) as conn:
            row = conn.execute("SELECT output_video_path FROM takes WHERE id=?", (take_id,)).fetchone()
            if not row:
                return False
            rel = row["output_video_path"]
            conn.execute("DELETE FROM takes WHERE id=?", (take_id,))
            conn.commit()
        video_path = (storage / rel).resolve()
        try:
            video_path.relative_to(storage)
            video_path.unlink(missing_ok=True)
            video_path.with_suffix(".json").unlink(missing_ok=True)
        except ValueError:
            pass
        _backup()
        return True


def save_take(
    capitulo: int,
    cena: int,
    video_source: Path,
    metadata: dict[str, Any],
    take: int | None = None,
) -> dict[str, Any]:
    storage = get_storage_root()
    folder = storage / "Capítulos" / f"Cap_{capitulo:02d}" / f"Cena_{cena:02d}"
    folder.mkdir(parents=True, exist_ok=True)
    with _lock:
        with closing(_connect()) as conn:
            chosen = take or (
                conn.execute(
                    "SELECT COALESCE(MAX(take),0)+1 FROM takes WHERE capitulo=? AND cena=?",
                    (capitulo, cena),
                ).fetchone()[0]
            )
            if conn.execute(
                "SELECT 1 FROM takes WHERE capitulo=? AND cena=? AND take=?",
                (capitulo, cena, chosen),
            ).fetchone():
                raise FileExistsError(f"Take {chosen} já existe nesta cena.")
            video_name = f"Take_{chosen:02d}.mp4"
            video_dest = folder / video_name
            sidecar_dest = folder / f"Take_{chosen:02d}.json"
            if video_dest.exists() or sidecar_dest.exists():
                raise FileExistsError(f"Take {chosen} já existe no armazenamento; escolha outro número.")
            temporary_video = video_dest.with_name(f".{video_dest.name}.{uuid4().hex}.tmp")
            shutil.copyfile(video_source, temporary_video)
            os.replace(temporary_video, video_dest)
            take_id = str(uuid4())
            created = now_iso()
            record = {
                "id": take_id,
                "capitulo": capitulo,
                "cena": cena,
                "take": chosen,
                "output_video_path": video_dest.relative_to(storage).as_posix(),
                "criado_em": created,
                **metadata,
            }
            write_atomic(sidecar_dest, json.dumps(record, ensure_ascii=False, indent=2).encode("utf-8"))
            conn.execute(
                "INSERT INTO takes VALUES(?,?,?,?,?,?,?)",
                (take_id, capitulo, cena, chosen, record["output_video_path"], json.dumps(record, ensure_ascii=False), created),
            )
            conn.commit()
        _backup()
    return record


def save_image_frame(capitulo: int, cena: int, image_source: Path, metadata: dict[str, Any]) -> dict[str, Any]:
    storage = get_storage_root()
    folder = storage / "Capítulos" / f"Cap_{capitulo:02d}" / f"Cena_{cena:02d}" / "Frames"
    folder.mkdir(parents=True, exist_ok=True)
    ext = image_source.suffix.lower() or ".png"
    frame_id = str(uuid4())
    dest = folder / f"Frame_{frame_id[:8]}{ext}"
    write_atomic(dest, image_source.read_bytes())
    record = {
        "id": frame_id,
        "capitulo": capitulo,
        "cena": cena,
        "relative_path": dest.relative_to(storage).as_posix(),
        "arquivo_local": str(dest),
        "criado_em": now_iso(),
        **metadata,
    }
    asset = save_asset(
        nome=f"Frame Cap {capitulo:02d} Cena {cena:02d} {frame_id[:8]}",
        tipo="imagem",
        relative_path=record["relative_path"],
        mime_type={".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp"}.get(ext, "image/png"),
        tamanho_bytes=dest.stat().st_size,
        descricao="Frame gerado no Image Studio",
    )
    record["asset_id"] = asset.get("id")
    write_atomic(dest.with_suffix(".json"), json.dumps(record, ensure_ascii=False, indent=2).encode("utf-8"))
    return record


def create_job(
    modo: str,
    titulo: str,
    payload: dict[str, Any],
    provider: str = "comfyui_local",
    prioridade: int = 0,
) -> dict[str, Any]:
    job_id = str(uuid4())
    now = now_iso()
    with _lock:
        with closing(_connect()) as conn:
            conn.execute(
                """
                INSERT INTO queue_jobs(id,status,modo,provider,titulo,progresso,prioridade,mensagem,payload_json,result_json,criado_em,atualizado_em)
                VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
                """,
                (
                    job_id,
                    "pendente",
                    modo,
                    provider,
                    titulo,
                    0,
                    int(prioridade),
                    None,
                    json.dumps(payload, ensure_ascii=False),
                    None,
                    now,
                    now,
                ),
            )
            conn.commit()
        _backup()
    return get_job(job_id) or {}


def get_job(job_id: str) -> dict[str, Any] | None:
    with _lock, closing(_connect()) as conn:
        return _decode_job(conn.execute("SELECT * FROM queue_jobs WHERE id=?", (job_id,)).fetchone())


def list_jobs(limit: int = 100) -> list[dict[str, Any]]:
    with _lock, closing(_connect()) as conn:
        rows = conn.execute(
            "SELECT * FROM queue_jobs ORDER BY prioridade DESC, criado_em DESC LIMIT ?",
            (limit,),
        ).fetchall()
        return [item for row in rows if (item := _decode_job(row)) is not None]


def next_pending_job() -> dict[str, Any] | None:
    with _lock, closing(_connect()) as conn:
        row = conn.execute(
            "SELECT * FROM queue_jobs WHERE status='pendente' ORDER BY prioridade DESC, criado_em ASC LIMIT 1"
        ).fetchone()
        return _decode_job(row)


def prioritize_job(job_id: str) -> dict[str, Any] | None:
    with _lock:
        with closing(_connect()) as conn:
            row = conn.execute("SELECT status FROM queue_jobs WHERE id=?", (job_id,)).fetchone()
            if not row or row["status"] != "pendente":
                return None
            max_prio = conn.execute("SELECT COALESCE(MAX(prioridade), 0) FROM queue_jobs").fetchone()[0]
            conn.execute(
                "UPDATE queue_jobs SET prioridade=?, atualizado_em=? WHERE id=?",
                (int(max_prio) + 1, now_iso(), job_id),
            )
            conn.commit()
        _backup()
    return get_job(job_id)


def clear_finished_jobs() -> int:
    with _lock:
        with closing(_connect()) as conn:
            cursor = conn.execute(
                "DELETE FROM queue_jobs WHERE status IN ('concluido', 'erro', 'cancelado')"
            )
            conn.commit()
            count = cursor.rowcount
        if count:
            _backup()
        return count


def update_job(
    job_id: str,
    *,
    status: str | None = None,
    progresso: int | None = None,
    mensagem: str | None = None,
    result: dict[str, Any] | None = None,
) -> dict[str, Any] | None:
    sets: list[str] = ["atualizado_em=?"]
    params: list[Any] = [now_iso()]
    if status is not None:
        sets.append("status=?")
        params.append(status)
    if progresso is not None:
        sets.append("progresso=?")
        params.append(int(progresso))
    if mensagem is not None:
        sets.append("mensagem=?")
        params.append(mensagem)
    if result is not None:
        sets.append("result_json=?")
        params.append(json.dumps(result, ensure_ascii=False))
    params.append(job_id)
    with _lock:
        with closing(_connect()) as conn:
            conn.execute(f"UPDATE queue_jobs SET {', '.join(sets)} WHERE id=?", params)
            conn.commit()
        _backup()
    return get_job(job_id)


def recover_interrupted_jobs() -> int:
    with _lock:
        with closing(_connect()) as conn:
            cursor = conn.execute(
                """
                UPDATE queue_jobs
                SET status='erro', mensagem='Interrompido por reinício do servidor.', atualizado_em=?
                WHERE status='executando'
                """,
                (now_iso(),),
            )
            conn.commit()
            count = cursor.rowcount
        if count:
            _backup()
        return count


def get_studio_settings() -> dict[str, float]:
    path = _settings_path()
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return {
            "default_fps": float(data.get("default_fps", get_default_fps())),
            "default_breathing_room_s": float(data.get("default_breathing_room_s", get_default_breathing_room_s())),
        }
    except (OSError, ValueError, TypeError):
        return {
            "default_fps": get_default_fps(),
            "default_breathing_room_s": get_default_breathing_room_s(),
        }


def save_studio_settings(
    default_fps: float | None = None,
    default_breathing_room_s: float | None = None,
) -> dict[str, float]:
    current = get_studio_settings()
    if default_fps is not None and default_fps > 0:
        current["default_fps"] = float(default_fps)
    if default_breathing_room_s is not None and default_breathing_room_s >= 0:
        current["default_breathing_room_s"] = float(default_breathing_room_s)
    write_atomic(_settings_path(), json.dumps(current, indent=2).encode("utf-8"))
    return current


initialize()
