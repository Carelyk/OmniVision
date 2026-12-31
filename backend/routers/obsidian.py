"""Local Obsidian vault bridge: settings, safe note writer and attachment store.

Notes are created with YAML frontmatter. Existing notes are never overwritten:
a numeric suffix is appended until a free filename is found.
"""
from __future__ import annotations

import json
import os
import re
from pathlib import Path
from urllib.parse import quote

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

router = APIRouter(prefix="/api/obsidian", tags=["obsidian"])

SETTINGS_FILE = Path(__file__).resolve().parent.parent / ".omnivision_settings.json"
INVALID_CHARS = re.compile(r'[<>:"/\\|?*\x00-\x1f]')


class VaultConfigRequest(BaseModel):
    vault_dir: str


class NoteAttachment(BaseModel):
    filename: str
    data_b64: str


class NoteRequest(BaseModel):
    title: str
    markdown: str = ""
    folder: str = "OmniVision"
    attachments: list[NoteAttachment] = []
    tags: list[str] = ["omnivision"]


def load_settings() -> dict:
    try:
        return json.loads(SETTINGS_FILE.read_text(encoding="utf-8"))
    except Exception:
        return {}


def save_settings(data: dict) -> None:
    try:
        SETTINGS_FILE.write_text(json.dumps(data, indent=2), encoding="utf-8")
    except Exception:
        pass


def candidates() -> list[Path]:
    home = Path.home()
    found: list[Path] = []
    env = os.environ.get("OMNIVISION_VAULT")
    if env:
        found.append(Path(env))
    found.extend(
        [
            home / "Documents" / "Obsidian Vault",
            home / "Documents" / "Obsidian",
            home / "Obsidian",
            home / "OneDrive" / "Documents" / "Obsidian Vault",
        ]
    )
    return found


def resolve_vault() -> tuple[Path | None, str]:
    configured = load_settings().get("vault_dir")
    if configured:
        path = Path(configured)
        if path.is_dir():
            return path, "configured"
    for path in candidates():
        if path.is_dir():
            return path, "auto-detected"
    return None, "not-found"


def safe_name(name: str, fallback: str = "note") -> str:
    cleaned = INVALID_CHARS.sub("-", name).strip().strip(".").strip()
    return (cleaned or fallback)[:80]


def unique_path(folder: Path, stem: str, suffix: str) -> Path:
    folder.mkdir(parents=True, exist_ok=True)
    candidate = folder / f"{stem}{suffix}"
    counter = 2
    while candidate.exists():
        candidate = folder / f"{stem}-{counter}{suffix}"
        counter += 1
    return candidate


def vault_uri(vault: Path, note_path: Path) -> str:
    relative = note_path.relative_to(vault).as_posix()
    if relative.lower().endswith(".md"):
        relative = relative[:-3]
    return f"obsidian://open?vault={quote(vault.name)}&file={quote(relative)}"


def write_note(
    title: str,
    markdown: str,
    folder: str = "OmniVision",
    attachments: list[tuple[str, bytes]] | None = None,
    tags: list[str] | None = None,
) -> dict:
    vault, source = resolve_vault()
    if vault is None:
        raise HTTPException(
            status_code=400,
            detail="No Obsidian vault configured. Set it in Settings or via OMNIVISION_VAULT.",
        )
    safe_folder = safe_name(folder, "OmniVision")
    target_dir = vault / safe_folder
    attachments_dir = vault / "attachments"
    written: list[dict] = []
    embeds: list[str] = []
    for raw_name, data in attachments or []:
        att_name = safe_name(Path(raw_name).stem, "attachment")
        suffix = Path(raw_name).suffix or ".bin"
        if suffix.lower() not in (".png", ".jpg", ".jpeg", ".webp", ".gif", ".pdf", ".svg", ".txt", ".csv", ".json"):
            suffix = ".bin"
        target = unique_path(attachments_dir, att_name, suffix)
        target.write_bytes(data)
        written.append({"name": target.name, "path": str(target)})
        embeds.append(f"![[{target.name}]]")
    today = __import__("datetime").date.today().isoformat()
    tag_list = ", ".join(tags or ["omnivision"])
    frontmatter = (
        "---\n"
        f"tanggal: {today}\n"
        f"diperbarui: {today}\n"
        "tipe: catatan\n"
        f"tags: [{tag_list}]\n"
        "source: OmniVision\n"
        "---\n\n"
    )
    body = markdown.strip()
    if embeds:
        body = (body + "\n\n" if body else "") + "\n".join(embeds)
    content = f"{frontmatter}# {title}\n\n{body}\n"
    note_path = unique_path(target_dir, safe_name(title, "OmniVision Note"), ".md")
    note_path.write_text(content, encoding="utf-8")
    return {
        "ok": True,
        "vault": str(vault),
        "vault_source": source,
        "note_path": str(note_path),
        "note_title": note_path.stem,
        "attachments": written,
        "uri": vault_uri(vault, note_path),
    }


@router.get("/config")
def get_config() -> dict:
    vault, source = resolve_vault()
    return {
        "configured": vault is not None,
        "vault_dir": str(vault) if vault else "",
        "source": source,
        "notes_dir_exists": bool(vault and (vault / "OpenCode Brain").is_dir()),
        "candidates": [str(p) for p in candidates() if p.is_dir()],
    }


@router.post("/config")
def set_config(req: VaultConfigRequest) -> dict:
    path = Path(req.vault_dir).expanduser()
    if not path.is_dir():
        raise HTTPException(status_code=400, detail=f"Directory does not exist: {path}")
    settings = load_settings()
    settings["vault_dir"] = str(path.resolve())
    save_settings(settings)
    return get_config()


@router.post("/notes")
def create_note(req: NoteRequest) -> dict:
    import base64

    attachments: list[tuple[str, bytes]] = []
    for item in req.attachments:
        raw = item.data_b64
        if "," in raw and raw.strip().startswith("data:"):
            raw = raw.split(",", 1)[1]
        try:
            attachments.append((item.filename, base64.b64decode(raw)))
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Invalid attachment data for {item.filename}: {exc}") from exc
    if not req.title.strip():
        raise HTTPException(status_code=400, detail="Note title is required")
    return write_note(req.title, req.markdown, req.folder, attachments, req.tags)
