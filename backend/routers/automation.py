"""Local automation webhook: run presets or saved recipes without the browser UI."""
from __future__ import annotations

import base64
import io
from pathlib import Path

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from presets import PRESETS, PRESET_HELP, apply_recipe_image, apply_recipe_pdf, run_preset

router = APIRouter(prefix="/api", tags=["automation"])

IMAGE_SUFFIXES = {".png", ".jpg", ".jpeg", ".bmp", ".tif", ".tiff", ".webp"}


class RunRecipeRequest(BaseModel):
    preset: str | None = None
    recipe: dict | None = None
    input_path: str | None = None
    file_b64: str | None = None
    filename: str | None = None
    title: str | None = None
    out_dir: str | None = None


def _load_input(req: RunRecipeRequest) -> tuple[bytes, str]:
    if req.input_path:
        path = Path(req.input_path).expanduser()
        if not path.is_file():
            raise HTTPException(status_code=400, detail=f"Input file not found: {path}")
        return path.read_bytes(), req.filename or path.name
    if req.file_b64:
        raw = req.file_b64
        if "," in raw and raw.strip().startswith("data:"):
            raw = raw.split(",", 1)[1]
        try:
            data = base64.b64decode(raw)
        except Exception as exc:
            raise HTTPException(status_code=400, detail=f"Invalid base64 payload: {exc}") from exc
        return data, req.filename or "upload.bin"
    raise HTTPException(status_code=400, detail="Provide input_path or file_b64")


def _apply_recipe_to_image(data: bytes, filename: str, recipe: dict) -> dict:
    try:
        return apply_recipe_image(data, filename, recipe)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


def _apply_recipe_to_pdf(data: bytes, filename: str, recipe: dict) -> dict:
    try:
        return apply_recipe_pdf(data, filename, recipe)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.get("/run-recipe/presets")
def list_presets() -> dict:
    return {"presets": [{"name": n, "description": PRESET_HELP[n]} for n in PRESETS]}


@router.post("/run-recipe")
def run_recipe(req: RunRecipeRequest) -> dict:
    data, filename = _load_input(req)
    if req.preset:
        try:
            result = run_preset(req.preset, data, filename=filename, title=req.title or "")
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        except HTTPException:
            raise
        except Exception as exc:
            raise HTTPException(status_code=500, detail=f"Preset failed: {exc}") from exc
    elif req.recipe:
        suffix = Path(filename).suffix.lower()
        if suffix == ".pdf":
            result = _apply_recipe_to_pdf(data, filename, req.recipe)
        elif suffix in IMAGE_SUFFIXES:
            result = _apply_recipe_to_image(data, filename, req.recipe)
        else:
            raise HTTPException(status_code=415, detail=f"Unsupported recipe input type: {suffix or 'unknown'}")
        result.setdefault("notes", [])
    else:
        raise HTTPException(status_code=400, detail="Provide a preset name or a recipe object")

    output_path = None
    if req.out_dir:
        out_dir = Path(req.out_dir).expanduser()
        out_dir.mkdir(parents=True, exist_ok=True)
        target = out_dir / result["filename"]
        target.write_bytes(result["bytes"])
        output_path = str(target)

    return {
        "ok": True,
        "preset": result.get("preset"),
        "filename": result["filename"],
        "mime": result["mime"],
        "size": len(result["bytes"]),
        "notes": result.get("notes", []),
        "output_path": output_path,
        "note": result.get("note"),
        "applied": result.get("applied"),
        "file_b64": base64.b64encode(result["bytes"]).decode("ascii"),
    }
