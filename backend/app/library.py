from __future__ import annotations

import json
import os
import shutil
import sqlite3
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from uuid import uuid4

from .config import STORAGE_ROOT
from .storage import safe_filename

_lock = threading.RLock()
_local_db = Path(os.getenv("NOVELA_DB_LOCAL_PATH", "/tmp/novelastudio.db"))
_drive_db = STORAGE_ROOT / "DB" / "novelastudio.db"
_local_db.parent.mkdir(parents=True, exist_ok=True)
_drive_db.parent.mkdir(parents=True, exist_ok=True)


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _connect() -> sqlite3.Connection:
    conn = sqlite3.connect(_local_db, timeout=30)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode=DELETE")
    conn.execute("PRAGMA busy_timeout=30000")
    return conn


def _backup() -> None:
    """Copia SQLite local para o Drive via backup API e rename atômico."""
    temp = _drive_db.with_name(f".{_drive_db.name}.{uuid4().hex}.tmp")
    source = sqlite3.connect(_local_db, timeout=30)
    destination = sqlite3.connect(temp, timeout=30)
    try:
        source.backup(destination)
        destination.commit()
    finally:
        destination.close()
        source.close()
    os.replace(temp, _drive_db)


def initialize() -> None:
    with _lock:
        if not _local_db.exists() and _drive_db.exists():
            shutil.copy2(_drive_db, _local_db)
        conn = _connect()
        try:
            conn.executescript("""
                CREATE TABLE IF NOT EXISTS characters (
                    id TEXT PRIMARY KEY, slug TEXT UNIQUE NOT NULL, nome TEXT NOT NULL,
                    prompt_ancora_en TEXT NOT NULL, elevenlabs_voice_id TEXT,
                    fotos_json TEXT NOT NULL DEFAULT '{}', criado_em TEXT NOT NULL, atualizado_em TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS locations (
                    id TEXT PRIMARY KEY, slug TEXT UNIQUE NOT NULL, nome TEXT NOT NULL,
                    prompt_ancora_en TEXT NOT NULL, fotos_json TEXT NOT NULL DEFAULT '[]',
                    criado_em TEXT NOT NULL, atualizado_em TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS takes (
                    id TEXT PRIMARY KEY, capitulo INTEGER NOT NULL, cena INTEGER NOT NULL,
                    take INTEGER NOT NULL, output_video_path TEXT NOT NULL, metadata_json TEXT NOT NULL,
                    criado_em TEXT NOT NULL, UNIQUE(capitulo, cena, take)
                );
            """)
            conn.commit()
        finally:
            conn.close()
        _backup()


def _decode(row: sqlite3.Row | None, photos_field: str = "fotos_json") -> dict[str, Any] | None:
    if row is None:
        return None
    item = dict(row)
    item["fotos"] = json.loads(item.pop(photos_field))
    return item


def list_entities(kind: str) -> list[dict[str, Any]]:
    table = "characters" if kind == "character" else "locations"
    with _lock, _connect() as conn:
        rows = conn.execute(f"SELECT * FROM {table} ORDER BY nome COLLATE NOCASE").fetchall()
        return [_decode(row) for row in rows]  # type: ignore[misc]


def get_entity(kind: str, entity_id: str) -> dict[str, Any] | None:
    table = "characters" if kind == "character" else "locations"
    with _lock, _connect() as conn:
        return _decode(conn.execute(f"SELECT * FROM {table} WHERE id=? OR slug=?", (entity_id, entity_id)).fetchone())


def _slug(value: str) -> str:
    import re
    import unicodedata
    normalized = unicodedata.normalize("NFKD", value).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", normalized).strip("-") or "item"


def save_entity(kind: str, entity_id: str | None, nome: str, prompt_ancora_en: str,
                voice_id: str | None = None, fotos: dict[str, str] | list[str] | None = None) -> dict[str, Any]:
    table = "characters" if kind == "character" else "locations"
    key = entity_id or str(uuid4())
    existing = get_entity(kind, key)
    slug = existing["slug"] if existing else f"{_slug(nome)}-{key[:8]}"
    now = now_iso()
    prev_photos = existing["fotos"] if existing else ({} if kind == "character" else [])
    photo_data = fotos if fotos is not None else prev_photos
    with _lock:
        conn = _connect()
        try:
            if kind == "character":
                conn.execute("""INSERT INTO characters(id,slug,nome,prompt_ancora_en,elevenlabs_voice_id,fotos_json,criado_em,atualizado_em)
                    VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET nome=excluded.nome,prompt_ancora_en=excluded.prompt_ancora_en,
                    elevenlabs_voice_id=excluded.elevenlabs_voice_id,fotos_json=excluded.fotos_json,atualizado_em=excluded.atualizado_em""",
                    (key, slug, nome, prompt_ancora_en, voice_id, json.dumps(photo_data, ensure_ascii=False), existing["criado_em"] if existing else now, now))
            else:
                conn.execute("""INSERT INTO locations(id,slug,nome,prompt_ancora_en,fotos_json,criado_em,atualizado_em)
                    VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET nome=excluded.nome,prompt_ancora_en=excluded.prompt_ancora_en,
                    fotos_json=excluded.fotos_json,atualizado_em=excluded.atualizado_em""",
                    (key, slug, nome, prompt_ancora_en, json.dumps(photo_data, ensure_ascii=False), existing["criado_em"] if existing else now, now))
            conn.commit()
        finally:
            conn.close()
        _backup()
    return get_entity(kind, key) or {}


def delete_entity(kind: str, entity_id: str) -> bool:
    table = "characters" if kind == "character" else "locations"
    with _lock:
        conn = _connect()
        try:
            cursor = conn.execute(f"DELETE FROM {table} WHERE id=? OR slug=?", (entity_id, entity_id))
            conn.commit()
        finally:
            conn.close()
        if cursor.rowcount:
            _backup()
        return bool(cursor.rowcount)


def list_takes() -> list[dict[str, Any]]:
    with _lock:
        conn = _connect()
        try:
            rows = conn.execute("SELECT metadata_json FROM takes ORDER BY capitulo DESC, cena DESC, take DESC").fetchall()
            return [json.loads(row["metadata_json"]) for row in rows]
        finally:
            conn.close()


def store_reference(kind: str, entity: dict[str, Any], filename: str, angle: str | None = None) -> str:
    parent = STORAGE_ROOT / ("Elenco" if kind == "character" else "Locações") / entity["slug"]
    parent.mkdir(parents=True, exist_ok=True)
    ext = Path(filename).suffix.lower()
    stem = angle if kind == "character" else f"ref_{len(entity['fotos']) + 1:02d}"
    destination = parent / f"{stem}{ext}"
    return str(destination)


def write_atomic(path: Path, content: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(f".{path.name}.{uuid4().hex}.tmp")
    temporary.write_bytes(content)
    os.replace(temporary, path)


def save_take(capitulo: int, cena: int, video_source: Path, metadata: dict[str, Any], take: int | None = None) -> dict[str, Any]:
    folder = STORAGE_ROOT / "Capítulos" / f"Cap_{capitulo:02d}" / f"Cena_{cena:02d}"
    folder.mkdir(parents=True, exist_ok=True)
    with _lock:
        conn = _connect()
        try:
            chosen = take or (conn.execute("SELECT COALESCE(MAX(take),0)+1 FROM takes WHERE capitulo=? AND cena=?", (capitulo, cena)).fetchone()[0])
            if conn.execute("SELECT 1 FROM takes WHERE capitulo=? AND cena=? AND take=?", (capitulo, cena, chosen)).fetchone():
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
            record = {"id": take_id, "capitulo": capitulo, "cena": cena, "take": chosen,
                      "output_video_path": video_dest.relative_to(STORAGE_ROOT).as_posix(), "criado_em": created, **metadata}
            write_atomic(sidecar_dest, json.dumps(record, ensure_ascii=False, indent=2).encode())
            conn.execute("INSERT INTO takes VALUES(?,?,?,?,?,?,?)", (take_id, capitulo, cena, chosen, record["output_video_path"], json.dumps(record, ensure_ascii=False), created))
            conn.commit()
        finally:
            conn.close()
        _backup()
    return record


initialize()
