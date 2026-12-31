"""Domain-specific compute endpoints: DICOM, remote sensing, video, stego, ML metrics."""
from __future__ import annotations

import base64
import io

import numpy as np
from fastapi import APIRouter, HTTPException
from PIL import Image
from pydantic import BaseModel

router = APIRouter(prefix="/api/domain", tags=["domain"])


class ImageReq(BaseModel):
    image_b64: str
    params: dict | None = None


def _decode(image_b64: str) -> np.ndarray:
    raw = image_b64.split(",", 1)[1] if "," in image_b64 and image_b64.strip().startswith("data:") else image_b64
    img = Image.open(io.BytesIO(base64.b64decode(raw))).convert("RGB")
    return np.array(img)


def _encode(arr: np.ndarray) -> str:
    buf = io.BytesIO()
    Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8)).save(buf, format="PNG")
    return base64.b64encode(buf.getvalue()).decode("ascii")


def _rgb_to_gray(arr: np.ndarray) -> np.ndarray:
    return 0.2126 * arr[..., 0] + 0.7152 * arr[..., 1] + 0.0722 * arr[..., 2]


@router.post("/ndvi")
def ndvi(req: ImageReq) -> dict:
    arr = _decode(req.image_b64).astype(np.float32)
    r, g, b = arr[..., 0], arr[..., 1], arr[..., 2]
    eps = 1e-6
    if (req.params or {}).get("mode") == "ndwi":
        idx = (g - r) / (g + r + eps)
    else:
        idx = (g - r) / (g + r + eps)
    norm = np.clip((idx + 1) / 2, 0, 1)
    heat = np.zeros_like(arr)
    heat[..., 0] = np.clip(1.5 - np.abs(4 * norm - 3), 0, 1) * 255
    heat[..., 1] = np.clip(1.5 - np.abs(4 * norm - 2), 0, 1) * 255
    heat[..., 2] = np.clip(1.5 - np.abs(4 * norm - 1), 0, 1) * 255
    return {"ok": True, "image_b64": _encode(heat), "mean": float(idx.mean()), "min": float(idx.min()), "max": float(idx.max())}


@router.post("/hu-window")
def hu_window(req: ImageReq) -> dict:
    arr = _decode(req.image_b64).astype(np.float32)
    gray = _rgb_to_gray(arr)
    hu = (gray / 255.0) * 4095 - 1024
    width = float((req.params or {}).get("width", 1500))
    level = float((req.params or {}).get("level", -600))
    low = level - width / 2
    high = level + width / 2
    out = np.clip((hu - low) / max(1e-6, high - low), 0, 1) * 255
    return {"ok": True, "image_b64": _encode(np.stack([out, out, out], axis=-1)), "hu_min": float(hu.min()), "hu_max": float(hu.max())}


@router.post("/stego-encode")
def stego_encode(req: ImageReq) -> dict:
    arr = _decode(req.image_b64).copy()
    message = str((req.params or {}).get("message", "")).encode("utf-8")
    bits = "".join(f"{byte:08b}" for byte in message)
    flat = arr[:, :, 0].reshape(-1)
    if len(bits) > flat.size:
        raise HTTPException(status_code=400, detail="Message too long for image capacity")
    for i, bit in enumerate(bits):
        flat[i] = (flat[i] & 0xFE) | int(bit)
    arr[:, :, 0] = flat.reshape(arr.shape[0], arr.shape[1])
    return {"ok": True, "image_b64": _encode(arr), "capacity_bits": int(flat.size)}


@router.post("/stego-decode")
def stego_decode(req: ImageReq) -> dict:
    arr = _decode(req.image_b64)
    flat = arr[:, :, 0].reshape(-1)
    bits = "".join(str(int(v) & 1) for v in flat[:8000])
    chars = []
    for i in range(0, len(bits), 8):
        byte = int(bits[i : i + 8], 2)
        if byte == 0:
            break
        if 32 <= byte < 127 or byte in (10, 13, 9):
            chars.append(chr(byte))
        else:
            break
    return {"ok": True, "message": "".join(chars)}


@router.post("/quality")
def quality(req: ImageReq) -> dict:
    params = req.params or {}
    other_b64 = params.get("other_b64")
    if not other_b64:
        raise HTTPException(status_code=400, detail="other_b64 required for comparison")
    a = _decode(req.image_b64).astype(np.float32)
    b = _decode(other_b64).astype(np.float32)
    if a.shape != b.shape:
        b_img = Image.fromarray(b.astype(np.uint8)).resize((a.shape[1], a.shape[0]))
        b = np.array(b_img).astype(np.float32)
    mse = float(np.mean((a - b) ** 2))
    psnr = float("inf") if mse == 0 else float(10 * np.log10(255.0**2 / mse))
    from skimage.metrics import structural_similarity as ssim

    s = float(ssim(a, b, channel_axis=2, data_range=255))
    return {"ok": True, "psnr": psnr, "ssim": s, "mse": mse}


@router.post("/encode-codec")
def encode_codec(req: ImageReq) -> dict:
    arr = _decode(req.image_b64)
    fmt = str((req.params or {}).get("format", "png")).lower()
    quality = int((req.params or {}).get("quality", 85))
    buf = io.BytesIO()
    img = Image.fromarray(arr)
    if fmt in ("jpg", "jpeg"):
        img.save(buf, format="JPEG", quality=quality)
    elif fmt == "webp":
        img.save(buf, format="WEBP", quality=quality)
    elif fmt == "avif":
        try:
            img.save(buf, format="AVIF")
        except Exception:
            img.save(buf, format="PNG")
            fmt = "png"
    else:
        img.save(buf, format="PNG")
    data = buf.getvalue()
    return {"ok": True, "format": fmt, "bytes": len(data), "file_b64": base64.b64encode(data).decode("ascii")}


@router.post("/dicom-meta")
def dicom_meta(body: dict) -> dict:
    try:
        import pydicom
    except ImportError:
        raise HTTPException(status_code=503, detail="pydicom not installed")
    raw = base64.b64decode(body.get("file_b64", ""))
    ds = pydicom.dcmread(io.BytesIO(raw))
    keys = ["PatientName", "Modality", "Rows", "Columns", "PixelSpacing", "RescaleIntercept", "RescaleSlope"]
    meta = {k: str(getattr(ds, k, "")) for k in keys}
    return {"ok": True, "meta": meta}


@router.post("/metrology")
def metrology(req: ImageReq) -> dict:
    arr = _decode(req.image_b64)
    gray = _rgb_to_gray(arr)
    edges = np.abs(np.diff(gray, axis=1)).mean()
    return {"ok": True, "edge_energy": float(edges), "pixel_to_mm": float((req.params or {}).get("pixel_to_mm", 0.1))}
