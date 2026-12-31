"""Privacy scrubbers: strip EXIF/GPS from images and metadata from PDFs."""
from __future__ import annotations

import base64

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from presets import strip_image_bytes, strip_pdf_bytes

router = APIRouter(prefix="/api/privacy", tags=["privacy"])


class ScrubRequest(BaseModel):
    filename: str = "file"
    file_b64: str


def _decode(raw: str) -> bytes:
    if "," in raw and raw.strip().startswith("data:"):
        raw = raw.split(",", 1)[1]
    try:
        return base64.b64decode(raw)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid base64 payload: {exc}") from exc


@router.post("/strip-metadata")
def strip_metadata(req: ScrubRequest) -> dict:
    data = _decode(req.file_b64)
    is_pdf = req.filename.lower().endswith(".pdf") or data[:5] == b"%PDF-"
    try:
        if is_pdf:
            cleaned, removed = strip_pdf_bytes(data)
            return {
                "ok": True,
                "kind": "pdf",
                "mime": "application/pdf",
                "filename": f"{req.filename.rsplit('.', 1)[0]}-clean.pdf",
                "removed": removed,
                "file_b64": base64.b64encode(cleaned).decode("ascii"),
            }
        cleaned, mime, removed = strip_image_bytes(data)
        suffix = {"image/jpeg": ".jpg", "image/webp": ".webp", "image/png": ".png"}[mime]
        stem = req.filename.rsplit(".", 1)[0] if "." in req.filename else req.filename
        return {
            "ok": True,
            "kind": "image",
            "mime": mime,
            "filename": f"{stem}-clean{suffix}",
            "removed": removed,
            "file_b64": base64.b64encode(cleaned).decode("ascii"),
        }
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"Could not scrub metadata: {exc}") from exc
