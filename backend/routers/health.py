"""Health, environment and tool discovery."""
from __future__ import annotations

import importlib.util
import platform
import shutil
import sys

from fastapi import APIRouter

router = APIRouter(tags=["health"])

PY_MODULES = [
    "fastapi",
    "uvicorn",
    "numpy",
    "scipy",
    "PIL",
    "cv2",
    "skimage",
    "imageio",
    "tifffile",
    "pypdf",
    "fitz",
    "pdfplumber",
    "reportlab",
    "docx",
    "pptx",
    "openpyxl",
    "onnxruntime",
    "sklearn",
    "pytesseract",
    "pyzbar",
    "torch",
    "torchvision",
    "ultralytics",
    "pydicom",
    "av",
    "paddleocr",
    "easyocr",
]

BINARIES = [
    ("tesseract", ["tesseract", "--version"]),
    ("ffmpeg", ["ffmpeg", "-version"]),
    ("magick", ["magick", "-version"]),
    ("soffice", ["soffice", "--version"]),
    ("gswin64c", ["gswin64c", "--version"]),
    ("pdftoppm", ["pdftoppm", "-v"]),
    ("matlab", ["matlab", "-batch", "disp(version)"]),
    ("node", ["node", "--version"]),
]


def _which(name: str) -> str | None:
    return shutil.which(name) or shutil.which(name + ".exe")


@router.get("/health")
def health() -> dict:
    tools = []
    for name, _cmd in BINARIES:
        found = _which(name)
        tools.append({"name": name, "available": bool(found), "detail": found or "missing"})
    py = []
    for mod in PY_MODULES:
        try:
            found = importlib.util.find_spec(mod) is not None
        except (ImportError, ValueError):
            found = False
        py.append({"name": mod, "available": found, "detail": "python module"})
    return {
        "online": True,
        "python": platform.python_version(),
        "platform": sys.platform,
        "binaries": tools,
        "modules": py,
    }


@router.get("/api/tools/status")
def tools_status() -> dict:
    result = []
    for name, cmd in BINARIES:
        found = _which(name)
        result.append({"name": name, "available": bool(found), "path": found or "", "command": " ".join(cmd)})
    return {"tools": result}
