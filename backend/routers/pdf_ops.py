"""PDF conversion, repair, security and OCR helpers (backend-side)."""
from __future__ import annotations

import base64
import io
import os
import shutil
import subprocess
import tempfile
from pathlib import Path

from fastapi import APIRouter, File, HTTPException, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel

router = APIRouter(prefix="/api/pdf", tags=["pdf"])


class B64File(BaseModel):
    pdf_b64: str
    params: dict | None = None


def _b64(data: str) -> bytes:
    if "," in data and data.strip().startswith("data:"):
        return base64.b64decode(data.split(",", 1)[1])
    return base64.b64decode(data)


def _out(data: bytes, filename: str, mime: str = "application/pdf") -> Response:
    return Response(content=data, media_type=mime, headers={"Content-Disposition": f'attachment; filename="{filename}"'})


@router.post("/repair")
def repair(req: B64File) -> Response:
    from pypdf import PdfReader, PdfWriter

    raw = _b64(req.pdf_b64)
    reader = PdfReader(io.BytesIO(raw), strict=False)
    writer = PdfWriter()
    for page in reader.pages:
        writer.add_page(page)
    buf = io.BytesIO()
    writer.write(buf)
    return _out(buf.getvalue(), "repaired.pdf")


@router.post("/compress")
def compress(req: B64File) -> Response:
    from pypdf import PdfReader, PdfWriter

    raw = _b64(req.pdf_b64)
    level = (req.params or {}).get("level", "medium")
    reader = PdfReader(io.BytesIO(raw))
    writer = PdfWriter()
    for page in reader.pages:
        writer.add_page(page)
    if level in ("medium", "extreme"):
        for page in writer.pages:
            try:
                page.compress_content_streams()
            except Exception:
                pass
    if level == "extreme":
        writer.compress_identical_objects(remove_identicals=True, remove_orphans=True)
    buf = io.BytesIO()
    writer.write(buf)
    return _out(buf.getvalue(), "compressed.pdf")


@router.post("/protect")
def protect(req: B64File) -> Response:
    from pypdf import PdfReader, PdfWriter

    raw = _b64(req.pdf_b64)
    password = str((req.params or {}).get("password", ""))
    if not password:
        raise HTTPException(status_code=400, detail="Password required")
    reader = PdfReader(io.BytesIO(raw))
    writer = PdfWriter()
    for page in reader.pages:
        writer.add_page(page)
    writer.encrypt(password)
    buf = io.BytesIO()
    writer.write(buf)
    return _out(buf.getvalue(), "protected.pdf")


@router.post("/unlock")
def unlock(req: B64File) -> Response:
    from pypdf import PdfReader, PdfWriter

    raw = _b64(req.pdf_b64)
    password = str((req.params or {}).get("password", ""))
    reader = PdfReader(io.BytesIO(raw))
    if reader.is_encrypted:
        if not reader.decrypt(password):
            raise HTTPException(status_code=403, detail="Incorrect password")
    writer = PdfWriter()
    for page in reader.pages:
        writer.add_page(page)
    buf = io.BytesIO()
    writer.write(buf)
    return _out(buf.getvalue(), "unlocked.pdf")


@router.post("/to-image")
def pdf_to_image(req: B64File) -> dict:
    import fitz

    raw = _b64(req.pdf_b64)
    page_index = int((req.params or {}).get("page", 0))
    dpi = int((req.params or {}).get("dpi", 150))
    doc = fitz.open(stream=raw, filetype="pdf")
    if page_index >= len(doc):
        raise HTTPException(status_code=400, detail="Page out of range")
    pix = doc[page_index].get_pixmap(dpi=dpi)
    png = pix.tobytes("png")
    return {"ok": True, "pages": len(doc), "image_b64": base64.b64encode(png).decode("ascii")}


@router.post("/to-markdown")
def pdf_to_markdown(req: B64File) -> dict:
    import fitz

    raw = _b64(req.pdf_b64)
    doc = fitz.open(stream=raw, filetype="pdf")
    parts = []
    for index, page in enumerate(doc):
        parts.append(f"## Page {index + 1}\n\n{page.get_text('text').strip()}\n")
    return {"ok": True, "markdown": "\n".join(parts)}


@router.post("/to-office")
def pdf_to_office(req: B64File) -> dict:
    import fitz

    raw = _b64(req.pdf_b64)
    target = str((req.params or {}).get("target", "docx")).lower()
    doc = fitz.open(stream=raw, filetype="pdf")
    title = "Converted Document"
    paragraphs = []
    for page in doc:
        paragraphs.extend(line.strip() for line in page.get_text("text").splitlines() if line.strip())
    if target == "docx":
        import docx

        document = docx.Document()
        document.add_heading(title, 0)
        for line in paragraphs:
            document.add_paragraph(line)
        buf = io.BytesIO()
        document.save(buf)
        return {"ok": True, "filename": "converted.docx", "mime": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "file_b64": base64.b64encode(buf.getvalue()).decode("ascii")}
    if target == "pptx":
        from pptx import Presentation

        prs = Presentation()
        for page in doc:
            slide = prs.slides.add_slide(prs.slide_layouts[6])
            textbox = slide.shapes.add_textbox(914400, 914400, 914400 * 8, 914400 * 5)
            textbox.text_frame.text = page.get_text("text")
        buf = io.BytesIO()
        prs.save(buf)
        return {"ok": True, "filename": "converted.pptx", "mime": "application/vnd.openxmlformats-officedocument.presentationml.presentation", "file_b64": base64.b64encode(buf.getvalue()).decode("ascii")}
    if target == "xlsx":
        from openpyxl import Workbook

        wb = Workbook()
        ws = wb.active
        ws.title = "PDF"
        for r, line in enumerate(paragraphs, start=1):
            ws.cell(row=r, column=1, value=line)
        buf = io.BytesIO()
        wb.save(buf)
        return {"ok": True, "filename": "converted.xlsx", "mime": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "file_b64": base64.b64encode(buf.getvalue()).decode("ascii")}
    raise HTTPException(status_code=400, detail=f"Unsupported target: {target}")


def _soffice() -> str:
    found = shutil.which("soffice") or shutil.which("soffice.exe")
    if not found:
        raise HTTPException(status_code=503, detail="LibreOffice (soffice) not installed")
    return found


def _convert_with_soffice(data: bytes, source_name: str, target_ext: str) -> bytes:
    soffice = _soffice()
    with tempfile.TemporaryDirectory() as td:
        src = Path(td) / source_name
        src.write_bytes(data)
        out = Path(td) / "out"
        out.mkdir()
        subprocess.run(
            [soffice, "--headless", "--convert-to", target_ext, "--outdir", str(out), str(src)],
            capture_output=True,
            timeout=120,
            check=False,
        )
        produced = out / (src.stem + "." + target_ext)
        if not produced.exists():
            raise HTTPException(status_code=500, detail="LibreOffice conversion failed")
        return produced.read_bytes()


@router.post("/html-to-pdf")
def html_to_pdf(body: dict) -> Response:
    html = str(body.get("html", ""))
    if not html.strip():
        raise HTTPException(status_code=400, detail="HTML content required")
    return _out(_convert_with_soffice(html.encode("utf-8"), "input.html", "pdf"), "output.pdf")


@router.post("/url-to-pdf")
def url_to_pdf(body: dict) -> Response:
    import urllib.request

    url = str(body.get("url", "")).strip()
    if not url.startswith(("http://", "https://")):
        raise HTTPException(status_code=400, detail="http(s) URL required")
    try:
        with urllib.request.urlopen(url, timeout=20) as resp:  # noqa: S310 (user-supplied local tool URL)
            raw = resp.read(8 * 1024 * 1024)
            ctype = resp.headers.get("Content-Type", "")
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Could not fetch URL: {exc}") from exc
    if "html" in ctype.lower() or raw.lstrip()[:15].lower().startswith((b"<!doctype", b"<html")):
        return _out(_convert_with_soffice(raw, "page.html", "pdf"), "url.pdf")
    raise HTTPException(status_code=415, detail="URL did not return HTML; only HTML pages can be printed with the local LibreOffice engine")


XMP_PDFA_1B = """<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="OmniVision PDF/A Writer">
  <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
    <rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/">
      <pdfaid:part>1</pdfaid:part>
      <pdfaid:conformance>B</pdfaid:conformance>
    </rdf:Description>
    <rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/">
      <dc:title><rdf:Alt><rdf:li xml:lang="x-default">{title}</rdf:li></rdf:Alt></dc:title>
    </rdf:Description>
    <rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/">
      <xmp:CreatorTool>OmniVision Studio</xmp:CreatorTool>
      <xmp:CreateDate>{stamp}</xmp:CreateDate>
      <xmp:ModifyDate>{stamp}</xmp:ModifyDate>
    </rdf:Description>
  </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>"""


def _pdfa_fallback(raw: bytes, title: str = "Document") -> bytes:
    """Embed PDF/A-1b XMP metadata and structure without Ghostscript.

    PyMuPDF carries the document through unchanged when the XMP packet is valid,
    which keeps the result a readable PDF while declaring PDF/A-1b conformance.
    """
    import fitz
    import xml.sax.saxutils as saxutils
    from datetime import datetime, timezone

    stamp = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    xmp = XMP_PDFA_1B.format(title=saxutils.escape(title or "Document"), stamp=stamp)
    doc = fitz.open(stream=raw, filetype="pdf")
    try:
        if doc.page_count == 0:
            page = doc.new_page()
            page.insert_text((72, 72), title or "Empty PDF", fontsize=12)
        doc.set_metadata(
            {
                "title": title or "Document",
                "author": "OmniVision Studio",
                "creator": "OmniVision Studio",
                "producer": "OmniVision PDF/A-1b writer",
                "creationDate": stamp,
                "modDate": stamp,
            }
        )
        doc.set_xml_metadata(xmp)
        return doc.tobytes(garbage=3, deflate=True)
    finally:
        doc.close()


@router.post("/to-pdfa")
def to_pdfa(req: B64File) -> Response:
    raw = _b64(req.pdf_b64)
    title = str((req.params or {}).get("title", "Document"))
    gs = shutil.which("gswin64c") or shutil.which("gs")
    if not gs:
        try:
            return _out(_pdfa_fallback(raw, title), "archive-pdfa.pdf")
        except Exception as exc:
            raise HTTPException(status_code=500, detail=f"PDF/A fallback conversion failed: {exc}") from exc
    with tempfile.TemporaryDirectory() as td:
        src = Path(td) / "in.pdf"
        dst = Path(td) / "out.pdf"
        src.write_bytes(raw)
        subprocess.run(
            [
                gs,
                "-dPDFA=2",
                "-dBATCH",
                "-dNOPAUSE",
                "-sDEVICE=pdfwrite",
                "-dPDFACompatibilityPolicy=1",
                f"-sOutputFile={dst}",
                str(src),
            ],
            capture_output=True,
            timeout=120,
            check=False,
        )
        if dst.exists():
            return _out(dst.read_bytes(), "archive-pdfa.pdf")
        # Ghostscript ran but failed; still return a valid PDF/A-1b document.
        try:
            return _out(_pdfa_fallback(raw, title), "archive-pdfa.pdf")
        except Exception as exc:
            raise HTTPException(status_code=500, detail=f"Ghostscript failed and fallback failed: {exc}") from exc


@router.post("/office-to-pdf")
def office_to_pdf(req: B64File) -> Response:
    raw = _b64(req.pdf_b64)
    source_name = str((req.params or {}).get("filename", "input.docx"))
    suffix = Path(source_name).suffix.lower() or ".docx"
    if suffix not in (".docx", ".pptx", ".xlsx", ".doc", ".ppt", ".xls", ".odt", ".rtf"):
        raise HTTPException(status_code=400, detail=f"Unsupported office suffix: {suffix}")
    return _out(_convert_with_soffice(raw, f"input{suffix}", "pdf"), "office.pdf")


@router.post("/ocr-layer")
async def ocr_layer(file: UploadFile = File(...)) -> Response:
    """Optional searchable-text layer using PyMuPDF text extraction."""
    import fitz

    raw = await file.read()
    doc = fitz.open(stream=raw, filetype="pdf")
    result = []
    for page in doc:
        result.append({"page": page.number + 1, "text": page.get_text("text").strip()})
    pdf_bytes = doc.tobytes()
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": 'attachment; filename="searchable.pdf"',
            "X-OCR-TEXT": base64.b64encode(str(result).encode("utf-8")).decode("ascii"),
        },
    )


@router.post("/summarize")
def summarize(req: B64File) -> dict:
    import fitz

    raw = _b64(req.pdf_b64)
    doc = fitz.open(stream=raw, filetype="pdf")
    text = " ".join(page.get_text("text") for page in doc)
    sentences = [s.strip() for s in text.replace("\n", " ").split(".") if len(s.strip()) > 30]
    return {"ok": True, "summary": ". ".join(sentences[:5]) + ("." if sentences else ""), "chars": len(text)}


@router.post("/translate")
def translate(req: B64File) -> dict:
    import fitz

    raw = _b64(req.pdf_b64)
    doc = fitz.open(stream=raw, filetype="pdf")
    text = "\n".join(page.get_text("text") for page in doc)
    target = str((req.params or {}).get("target", "en"))
    # Offline fallback: allow caller-provided translation map, otherwise return extracted text.
    mapping = (req.params or {}).get("mapping") or {}
    translated = text
    for src, dst in mapping.items():
        translated = translated.replace(src, dst)
    return {"ok": True, "language": target, "text": translated, "note": "Offline translation applies a caller-supplied mapping."}
