"""RAG router: local vault indexing and grounded question answering."""
from __future__ import annotations

import base64
from pathlib import Path

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

import rag as store

router = APIRouter(prefix="/api/rag", tags=["rag"])


class VaultIndexRequest(BaseModel):
    vault_dir: str | None = None


class PdfIndexRequest(BaseModel):
    filename: str
    pdf_b64: str


class NoteIndexRequest(BaseModel):
    title: str
    markdown: str
    path: str | None = None


class AskRequest(BaseModel):
    question: str
    limit: int = 6
    kinds: list[str] | None = None


def _decode(raw: str) -> bytes:
    if "," in raw and raw.strip().startswith("data:"):
        raw = raw.split(",", 1)[1]
    return base64.b64decode(raw)


def _resolve_vault(requested: str | None) -> Path:
    if requested:
        path = Path(requested).expanduser()
        if path.is_dir():
            return path
    from routers.obsidian import resolve_vault

    vault, _ = resolve_vault()
    if vault is None:
        raise HTTPException(status_code=400, detail="No Obsidian vault configured or detected.")
    return vault


@router.get("/stats")
def get_stats() -> dict:
    return {"ok": True, **store.stats()}


@router.post("/index/vault")
def index_vault(req: VaultIndexRequest) -> dict:
    vault = _resolve_vault(req.vault_dir)
    try:
        result = store.index_vault(str(vault))
    except FileNotFoundError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"ok": True, **result, **store.stats()}


@router.post("/index/pdf")
def index_pdf(req: PdfIndexRequest) -> dict:
    if not req.filename.strip():
        raise HTTPException(status_code=400, detail="Filename is required")
    try:
        data = _decode(req.pdf_b64)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid PDF payload: {exc}") from exc
    try:
        added = store.index_pdf_bytes(source=f"pdf:{req.filename}", filename=req.filename, data=data)
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Could not index PDF: {exc}") from exc
    if added == 0:
        raise HTTPException(
            status_code=422,
            detail="PDF has no extractable text layer. Run OCR first, then index the OCR text.",
        )
    return {"ok": True, "chunks_added": added, "filename": req.filename, **store.stats()}


@router.post("/index/note")
def index_note(req: NoteIndexRequest) -> dict:
    if not req.title.strip():
        raise HTTPException(status_code=400, detail="Title is required")
    added = store.add_document(
        source=f"note:{req.path or req.title}",
        kind="note",
        title=req.title,
        text=req.markdown,
        path=req.path,
    )
    return {"ok": True, "chunks_added": added, "title": req.title, **store.stats()}


@router.post("/ask")
def ask(req: AskRequest) -> dict:
    question = req.question.strip()
    if not question:
        raise HTTPException(status_code=400, detail="Question is required")
    hits = store.search(question, limit=max(1, min(20, req.limit)), kinds=req.kinds)
    if not hits:
        return {
            "ok": True,
            "question": question,
            "answer": "No matching material in the local index yet. Index PDFs or the Obsidian vault first.",
            "citations": [],
        }
    top = hits[:3]
    lines = [f"{index + 1}. {hit['title']}" + (f" (page {hit['page']})" if hit.get("page") else "") + f": {hit['snippet']}" for index, hit in enumerate(top)]
    answer = "Grounded excerpts from your local index:\n\n" + "\n\n".join(lines)
    citations = [
        {
            "index": index + 1,
            "source": hit["source"],
            "kind": hit["kind"],
            "title": hit["title"],
            "page": hit["page"],
            "path": hit["path"],
            "snippet": hit["snippet"],
            "score": hit["score"],
        }
        for index, hit in enumerate(hits)
    ]
    return {"ok": True, "question": question, "answer": answer, "citations": citations}


@router.post("/clear")
def clear_index(source: str | None = None) -> dict:
    removed = store.clear(source)
    return {"ok": True, "removed": removed, **store.stats()}
