"""12-tool hub status + watch folder daemon."""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import threading
import time
from pathlib import Path

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

router = APIRouter(prefix="/api/tools", tags=["tools"])

TOOLS = [
    ("OpenCV", "cv2", ["python", "-c", "import cv2; print(cv2.__version__)"], False, "pip install opencv-python"),
    ("scikit-image", "skimage", ["python", "-c", "import skimage; print(skimage.__version__)"], False, "pip install scikit-image"),
    ("Pillow", "PIL", ["python", "-c", "import PIL; print(PIL.__version__)"], False, "pip install pillow"),
    ("ImageMagick", "magick", ["magick", "-version"], True, "winget install ImageMagick.ImageMagick"),
    ("FFmpeg", "ffmpeg", ["ffmpeg", "-version"], True, "winget install Gyan.FFmpeg"),
    ("MATLAB", "matlab", ["matlab", "-batch", "disp(version)"], True, "Install MATLAB with the Command Line Interface"),
    ("PyTorch", "torch", ["python", "-c", "import torch; print(torch.__version__)"], True, "pip install torch torchvision"),
    ("Ultralytics YOLO", "ultralytics", ["python", "-c", "import ultralytics; print(ultralytics.__version__)"], True, "pip install ultralytics"),
    ("detectron2", "detectron2", ["python", "-c", "import detectron2; print(detectron2.__version__)"], True, "pip install detectron2 -f https://dl.fbaipublicfiles.com/detectron2/wheels/cu121/torch2.1/index.html"),
    ("labelme/labelimg", "labelimg", ["labelimg", "--version"], True, "pip install labelme"),
    ("ONNX Runtime", "onnxruntime", ["python", "-c", "import onnxruntime; print(onnxruntime.__version__)"], False, "pip install onnxruntime"),
    ("Tesseract", "tesseract", ["tesseract", "--version"], True, "winget install UB-Mannheim.TesseractOCR"),
]

MISSING_MODULE_RE = re.compile(r"(?:ModuleNotFoundError|ImportError)[^\n]*")


def _probe(name: str, binary: str, cmd: list[str], optional: bool, install: str) -> dict:
    found = shutil.which(binary) or shutil.which(binary + ".exe")
    if found:
        return {
            "name": name,
            "available": True,
            "optional": optional,
            "status": "ready",
            "detail": found,
            "install": install,
        }
    if cmd[:2] == ["python", "-c"]:
        try:
            out = subprocess.run(cmd, capture_output=True, text=True, timeout=8, check=False)
            if out.returncode == 0:
                return {
                    "name": name,
                    "available": True,
                    "optional": optional,
                    "status": "ready",
                    "detail": (out.stdout or "").strip()[:140] or binary,
                    "install": install,
                }
            raw = (out.stderr or out.stdout or "").strip()
            m = MISSING_MODULE_RE.search(raw) or re.search(r"ModuleNotFoundError[^\n]*", raw)
            if m:
                missing = m.group(0).split("'")[-2] if "'" in m.group(0) else m.group(0)
                detail = f"Python module '{missing}' is not installed."
            elif "No module named" in raw:
                missing = raw.split("No module named")[-1].strip().strip("'\"")
                detail = f"Python module '{missing}' is not installed."
            else:
                detail = "Not installed or not importable."
            return {
                "name": name,
                "available": False,
                "optional": optional,
                "status": "not_installed",
                "detail": detail,
                "install": install,
            }
        except Exception:
            return {
                "name": name,
                "available": False,
                "optional": optional,
                "status": "not_installed",
                "detail": "Probe timed out or could not start.",
                "install": install,
            }
    return {
        "name": name,
        "available": False,
        "optional": optional,
        "status": "not_installed",
        "detail": f"Executable '{binary}' was not found on PATH.",
        "install": install,
    }


@router.get("/inspect")
def inspect() -> dict:
    return {"tools": [_probe(n, b, c, opt, ins) for n, b, c, opt, ins in TOOLS]}


class WatchRequest(BaseModel):
    folder: str
    recipe: dict
    interval: float = 5.0


_watchers: dict[str, dict] = {}

IMAGE_SUFFIXES = {".png", ".jpg", ".jpeg", ".bmp", ".tif", ".tiff", ".webp"}


def copy_file(path: Path, out_dir: Path) -> Path | None:
    try:
        out_dir.mkdir(exist_ok=True)
        target = out_dir / path.name
        shutil.copyfile(path, target)
        return target
    except Exception:
        return None


def _apply_recipe(img, steps: list[dict]):
    """Run supported recipe steps via OpenCV. Returns (image, applied_ops)."""
    import cv2

    applied: list[str] = []
    cur = img
    for step in steps or []:
        if not isinstance(step, dict) or step.get("enabled") is False:
            continue
        op = str(step.get("op", "")).strip()
        params = step.get("params") or {}
        if not op:
            continue
        try:
            if op in ("grayscale", "luminance"):
                cur = cv2.cvtColor(cur, cv2.COLOR_BGR2GRAY) if cur.ndim == 3 else cur
            elif op == "threshold-global-binary":
                gray = cur if cur.ndim == 2 else cv2.cvtColor(cur, cv2.COLOR_BGR2GRAY)
                _, cur = cv2.threshold(gray, int(params.get("threshold", 128)), 255, cv2.THRESH_BINARY)
            elif op == "otsu":
                gray = cur if cur.ndim == 2 else cv2.cvtColor(cur, cv2.COLOR_BGR2GRAY)
                _, cur = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
            elif op == "canny":
                gray = cur if cur.ndim == 2 else cv2.cvtColor(cur, cv2.COLOR_BGR2GRAY)
                cur = cv2.Canny(gray, int(params.get("low", 80)), int(params.get("high", 180)))
            elif op in ("gaussian-blur", "gaussian_blur"):
                sigma = float(params.get("sigma", 1.5))
                cur = cv2.GaussianBlur(cur, (0, 0), sigmaX=sigma)
            elif op in ("median-blur", "median_blur"):
                k = int(params.get("ksize", 5)) | 1
                cur = cv2.medianBlur(cur, k)
            elif op == "bilateral":
                cur = cv2.bilateralFilter(
                    cur, int(params.get("d", 9)), float(params.get("sigma_color", 75)), float(params.get("sigma_space", 75))
                )
            elif op in ("sobel", "sharpen"):
                gray = cur if cur.ndim == 2 else cv2.cvtColor(cur, cv2.COLOR_BGR2GRAY)
                cur = cv2.convertScaleAbs(cv2.Sobel(gray, cv2.CV_64F, 1, 0, ksize=3))
            elif op == "invert":
                cur = 255 - cur
            elif op in ("histogram-equalization", "histogram_equalization"):
                gray = cur if cur.ndim == 2 else cv2.cvtColor(cur, cv2.COLOR_BGR2GRAY)
                cur = cv2.equalizeHist(gray)
            elif op == "resize":
                scale = max(0.05, float(params.get("scale", 0.5)))
                cur = cv2.resize(cur, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)
            else:
                continue
            applied.append(op)
        except Exception:
            continue
    return cur, applied


def process_image(path: Path, out_dir: Path, recipe: dict) -> bool:
    try:
        import cv2
    except Exception:
        return False
    steps = list((recipe or {}).get("steps") or [])
    if not steps:
        return False
    try:
        img = cv2.imread(str(path), cv2.IMREAD_UNCHANGED)
        if img is None:
            return False
        out_img, applied = _apply_recipe(img, steps)
        if not applied:
            return False
        out_dir.mkdir(exist_ok=True)
        suffix = ".png"
        target = out_dir / f"{path.stem}-recipe{suffix}"
        return bool(cv2.imwrite(str(target), out_img))
    except Exception:
        return False


def process_pdf(path: Path, out_dir: Path, recipe: dict) -> bool:
    """Apply a rotate recipe step to PDF pages with pypdf when available."""
    name = str((recipe or {}).get("name", "")).lower()
    steps = list((recipe or {}).get("steps") or [])
    wants_rotate = "rotate" in name or any(
        isinstance(s, dict) and str(s.get("op", "")).startswith("rotate") for s in steps
    )
    if not wants_rotate:
        return False
    try:
        import pypdf
    except Exception:
        return False
    try:
        reader = pypdf.PdfReader(str(path))
        writer = pypdf.PdfWriter()
        for page in reader.pages:
            page.rotate(90)
            writer.add_page(page)
        out_dir.mkdir(exist_ok=True)
        target = out_dir / f"{path.stem}-processed.pdf"
        with open(target, "wb") as fh:
            writer.write(fh)
        return True
    except Exception:
        return False


@router.post("/watch/start")
def watch_start(req: WatchRequest) -> dict:
    folder = Path(req.folder).expanduser()
    if not folder.is_dir():
        raise HTTPException(status_code=400, detail="Folder does not exist")
    key = str(folder.resolve())
    if key in _watchers:
        return {"ok": True, "status": "already running", "folder": key}
    state = {"running": True, "seen": set(), "processed": []}
    _watchers[key] = state

    out_dir = folder / "_out"

    def loop() -> None:
        while state["running"]:
            try:
                if not folder.exists():
                    time.sleep(max(1.0, float(req.interval)))
                    continue
                for path in sorted(folder.iterdir()):
                    if not path.is_file():
                        continue
                    name = path.name
                    if name in state["seen"] or name.lower().endswith((".tmp", ".part")):
                        continue
                    state["seen"].add(name)
                    if path.suffix.lower() in IMAGE_SUFFIXES and process_image(path, out_dir, req.recipe):
                        state["processed"].append(
                            {"in": name, "out": str(out_dir / f"{path.stem}-recipe.png"), "engine": "recipe", "at": time.time()}
                        )
                        continue
                    if path.suffix.lower() == ".pdf" and process_pdf(path, out_dir, req.recipe):
                        state["processed"].append(
                            {"in": name, "out": str(out_dir / f"{path.stem}-processed.pdf"), "engine": "recipe", "at": time.time()}
                        )
                        continue
                    log_entry = {"in": name, "at": time.time(), "engine": "raw-copy"}
                    copied = copy_file(path, out_dir)
                    if copied is not None:
                        log_entry["out"] = str(copied)
                    log_entry["status"] = "queued_unprocessed"
                    state["processed"].append(log_entry)
            except Exception as exc:
                state.setdefault("errors", []).append(str(exc))
            time.sleep(max(1.0, float(req.interval)))

    threading.Thread(target=loop, daemon=True).start()
    return {"ok": True, "status": "started", "folder": key}


@router.post("/watch/stop")
def watch_stop(body: dict) -> dict:
    folder = str(Path(str(body.get("folder", ""))).expanduser().resolve())
    state = _watchers.pop(folder, None)
    if state:
        state["running"] = False
        return {"ok": True, "status": "stopped", "processed": len(state["processed"])}
    return {"ok": True, "status": "not running"}


@router.get("/watch/status")
def watch_status() -> dict:
    return {
        "watchers": [
            {"folder": k, "running": v["running"], "processed": len(v["processed"])}
            for k, v in _watchers.items()
        ]
    }
