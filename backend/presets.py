"""Headless presets shared by the CLI, /api/run-recipe and privacy tools."""
from __future__ import annotations

import base64
import io
from pathlib import Path

PRESETS = ["compress-pdf", "ocr-pdf", "remove-bg", "strip-metadata", "save-to-obsidian"]

PRESET_HELP = {
    "compress-pdf": "Compress a PDF by re-writing pages and compressing streams.",
    "ocr-pdf": "Extract the text layer of a PDF into a .txt sidecar with page breaks.",
    "remove-bg": "Remove a flat background from an image and save transparent PNG.",
    "strip-metadata": "Wipe EXIF/GPS from images and metadata from PDFs.",
    "save-to-obsidian": "Create a Markdown note in the Obsidian vault with attachment wikilinks.",
}


# --------------------------------------------------------------------------
# Strippers
# --------------------------------------------------------------------------
def strip_image_bytes(data: bytes) -> tuple[bytes, str, list[str]]:
    from PIL import Image

    img = Image.open(io.BytesIO(data))
    fmt = (img.format or "PNG").upper()
    removed = ["exif", "gps", "xmp", "iptc", "comment"]
    img.load()
    buf = io.BytesIO()
    if fmt == "JPEG":
        img.convert("RGB").save(buf, "JPEG", quality=92)
        return buf.getvalue(), "image/jpeg", removed
    if fmt == "WEBP":
        img.convert("RGBA" if "A" in img.getbands() else "RGB").save(buf, "WEBP", quality=92)
        return buf.getvalue(), "image/webp", removed
    # PNG, BMP, TIFF and others are normalized to a clean PNG.
    img.convert("RGBA" if "A" in img.getbands() else "RGB").save(buf, "PNG")
    return buf.getvalue(), "image/png", removed


def strip_pdf_bytes(data: bytes) -> tuple[bytes, list[str]]:
    removed = ["author", "creator", "producer", "title", "subject", "keywords", "xmp", "docinfo", "attachments"]
    try:
        import fitz  # PyMuPDF

        doc = fitz.open(stream=data, filetype="pdf")
        doc.scrub(
            metadata=True,
            xml_metadata=True,
            embedded_files=True,
            hidden_text=True,
            javascript=True,
            attached_files=True,
            remove_links=False,
        )
        doc.set_metadata({})
        out = doc.tobytes(garbage=4, deflate=True)
        doc.close()
        return out, removed
    except ImportError:
        pass
    from pypdf import PdfReader, PdfWriter

    reader = PdfReader(io.BytesIO(data))
    writer = PdfWriter()
    for page in reader.pages:
        writer.add_page(page)
    writer.add_metadata({})
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue(), removed


# --------------------------------------------------------------------------
# Presets
# --------------------------------------------------------------------------
def _compress_pdf(data: bytes, **_kw) -> dict:
    from pypdf import PdfReader, PdfWriter

    reader = PdfReader(io.BytesIO(data), strict=False)
    writer = PdfWriter()
    for page in reader.pages:
        writer.add_page(page)
    for page in writer.pages:
        try:
            page.compress_content_streams()
        except Exception:
            pass
    writer.compress_identical_objects(remove_identicals=True, remove_orphans=True)
    buf = io.BytesIO()
    writer.write(buf)
    out = buf.getvalue()
    return {"bytes": out, "filename": "compressed.pdf", "mime": "application/pdf", "notes": [f"{len(data)} -> {len(out)} bytes"]}


def _ocr_pdf(data: bytes, filename: str = "document.pdf", **_kw) -> dict:
    import fitz

    doc = fitz.open(stream=data, filetype="pdf")
    parts: list[str] = []
    for index, page in enumerate(doc, start=1):
        parts.append(f"--- Page {index} ---\n{page.get_text('text').strip()}\n")
    text = "\n".join(parts)
    stem = Path(filename).stem or "document"
    return {
        "bytes": text.encode("utf-8"),
        "filename": f"{stem}-ocr.txt",
        "mime": "text/plain",
        "notes": [f"extracted text from {len(doc)} page(s)"],
    }


def _remove_bg(data: bytes, **_kw) -> dict:
    import numpy as np
    from PIL import Image

    img = Image.open(io.BytesIO(data)).convert("RGBA")
    arr = np.asarray(img).astype(np.int16)
    border = np.concatenate([arr[0, :, :3], arr[-1, :, :3], arr[:, 0, :3], arr[:, -1, :3]])
    bg = np.median(border, axis=0)
    dist = np.sqrt(((arr[:, :, :3] - bg) ** 2).sum(axis=2))
    alpha = arr[:, :, 3]
    arr[:, :, 3] = np.where(dist < 38, 0, alpha)
    out_img = Image.fromarray(arr.astype("uint8"), "RGBA")
    buf = io.BytesIO()
    out_img.save(buf, "PNG")
    cleared = float((arr[:, :, 3] == 0).mean() * 100.0)
    return {"bytes": buf.getvalue(), "filename": "no-background.png", "mime": "image/png", "notes": [f"background colour near {bg.astype(int).tolist()}, {cleared:.0f}% pixels cleared"]}


def _strip_metadata(data: bytes, filename: str = "file", **_kw) -> dict:
    is_pdf = filename.lower().endswith(".pdf") or data[:5] == b"%PDF-"
    if is_pdf:
        out, removed = strip_pdf_bytes(data)
        return {"bytes": out, "filename": f"{Path(filename).stem}-clean.pdf", "mime": "application/pdf", "notes": [f"removed: {', '.join(removed)}"]}
    out, mime, removed = strip_image_bytes(data)
    suffix = {"image/jpeg": ".jpg", "image/webp": ".webp", "image/png": ".png"}[mime]
    return {"bytes": out, "filename": f"{Path(filename).stem}-clean{suffix}", "mime": mime, "notes": [f"removed: {', '.join(removed)}"]}


def _save_to_obsidian(data: bytes, filename: str = "file", title: str = "", **_kw) -> dict:
    from routers.obsidian import write_note

    stem = Path(filename).stem or "capture"
    note_title = title or f"OmniVision {stem}"
    is_pdf = filename.lower().endswith(".pdf") or data[:5] == b"%PDF-"
    is_image = Path(filename).suffix.lower() in (".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".tif", ".tiff")
    attachments: list[tuple[str, bytes]] = []
    lines: list[str] = []
    if is_pdf:
        attachments.append((f"{stem}.pdf", data))
        try:
            import fitz

            doc = fitz.open(stream=data, filetype="pdf")
            text = "\n\n".join(page.get_text("text").strip() for page in doc).strip()
            lines.append(text[:4000] if text else "PDF has no extractable text layer.")
        except Exception:
            lines.append("PDF attached without text extraction.")
    elif is_image:
        _, mime, _ = strip_image_bytes(data)
        suffix = {"image/jpeg": ".jpg", "image/webp": ".webp", "image/png": ".png"}[mime]
        attachments.append((f"{stem}{suffix}", data))
        lines.append("Image attached below.")
    else:
        lines.append("```text\n" + data.decode("utf-8", errors="replace")[:6000] + "\n```")
    result = write_note(note_title, "\n\n".join(lines), "OmniVision", attachments)
    return {
        "bytes": json_bytes(result),
        "filename": f"{Path(result['note_path']).name}",
        "mime": "application/json",
        "notes": [f"note saved at {result['note_path']}", f"obsidian uri: {result['uri']}"],
        "note": result,
    }


def json_bytes(payload: dict) -> bytes:
    import json

    return json.dumps(payload, indent=2).encode("utf-8")


_RUNNERS = {
    "compress-pdf": _compress_pdf,
    "ocr-pdf": _ocr_pdf,
    "remove-bg": _remove_bg,
    "strip-metadata": _strip_metadata,
    "save-to-obsidian": _save_to_obsidian,
}


def apply_recipe_image(data: bytes, filename: str, recipe: dict) -> dict:
    """Run recipe steps on an image, delegating kernel/script steps to their engines."""
    import cv2
    import numpy as np

    from routers.tools_hub import _apply_recipe

    arr = np.frombuffer(data, np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_UNCHANGED)
    if img is None:
        raise ValueError("Could not decode image for recipe")
    applied: list[str] = []
    current = img
    for step in list((recipe or {}).get("steps") or []):
        if not isinstance(step, dict):
            continue
        op = str(step.get("op", "")).strip()
        params = step.get("params") or {}
        if op in ("js-kernel", "python-script"):
            code = str(params.get("code", "")).strip()
            if not code:
                continue
            if op == "python-script":
                from scripts_runner import run_python_script

                ok, buf = cv2.imencode(".png", current)
                if not ok:
                    continue
                out = run_python_script(code, buf.tobytes())
                decoded = cv2.imdecode(np.frombuffer(out["png_bytes"], np.uint8), cv2.IMREAD_UNCHANGED)
                if decoded is None:
                    continue
                current = decoded
                applied.append(f"{op}:script")
            else:
                # JS kernels are browser-side; the CLI cannot execute them.
                continue
            continue
        single, ops = _apply_recipe(current, [step])
        current = single
        applied.extend(ops)
    if not applied:
        raise ValueError("No supported recipe step matched (JS kernels run in the browser only)")
    ok, buf = cv2.imencode(".png", current)
    if not ok:
        raise ValueError("Failed to encode recipe output")
    stem = Path(filename).stem or "image"
    return {
        "bytes": buf.tobytes(),
        "filename": f"{stem}-recipe.png",
        "mime": "image/png",
        "applied": applied,
        "notes": [f"applied: {', '.join(applied)}"],
    }


def apply_recipe_pdf(data: bytes, filename: str, recipe: dict) -> dict:
    """Run PDF recipe steps: rotate, strip-metadata, compress-pdf, to-pdfa."""
    name = str((recipe or {}).get("name", "")).lower()
    steps = list((recipe or {}).get("steps") or [])
    applied: list[str] = []
    current = data
    notes: list[str] = []

    def _rotate(payload: bytes) -> bytes:
        from pypdf import PdfReader, PdfWriter

        reader = PdfReader(io.BytesIO(payload))
        writer = PdfWriter()
        for page in reader.pages:
            page.rotate(90)
            writer.add_page(page)
        buf = io.BytesIO()
        writer.write(buf)
        return buf.getvalue()

    def _strip(payload: bytes) -> bytes:
        out, removed = strip_pdf_bytes(payload)
        notes.append(f"removed: {', '.join(removed)}")
        return out

    def _compress(payload: bytes) -> bytes:
        out = _compress_pdf(payload)["bytes"]
        notes.append(f"compressed {len(payload)} -> {len(out)} bytes")
        return out

    def _pdfa(payload: bytes) -> bytes:
        from routers.pdf_ops import _pdfa_fallback

        notes.append("embedded PDF/A-1b XMP metadata")
        return _pdfa_fallback(payload, Path(filename).stem or "Document")

    ops = [str(step.get("op", "")).strip().lower() for step in steps if isinstance(step, dict)]
    if not ops and "rotate" in name:
        ops = ["rotate"]

    for op in ops:
        if op.startswith("rotate"):
            current = _rotate(current)
            applied.append("rotate")
        elif op in ("strip-metadata", "strip_metadata", "stripmetadata"):
            current = _strip(current)
            applied.append("strip-metadata")
        elif op in ("compress-pdf", "compress_pdf", "compress"):
            current = _compress(current)
            applied.append("compress-pdf")
        elif op in ("to-pdfa", "pdfa", "pdfa-1b"):
            current = _pdfa(current)
            applied.append("to-pdfa")
        elif op == "python-script":
            notes.append("python-script steps only run on images")
        elif op == "js-kernel":
            notes.append("js-kernel steps are browser-side")
        else:
            continue

    if not applied:
        raise ValueError("PDF recipe has no supported server-side step")
    stem = Path(filename).stem or "document"
    return {
        "bytes": current,
        "filename": f"{stem}-processed.pdf",
        "mime": "application/pdf",
        "applied": applied,
        "notes": notes or [f"applied: {', '.join(applied)}"],
    }


def run_preset(name: str, data: bytes, filename: str = "file", title: str = "") -> dict:
    key = name.strip().lower()
    runner = _RUNNERS.get(key)
    if runner is None:
        raise ValueError(f"Unknown preset: {name}. Available: {', '.join(PRESETS)}")
    out = runner(data, filename=filename, title=title)
    return {"preset": key, **out}
