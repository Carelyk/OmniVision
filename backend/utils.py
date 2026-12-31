"""Shared helpers for the OmniVision compute backend."""
from __future__ import annotations

import base64
import io
import os
import shutil
from pathlib import Path

import numpy as np
from PIL import Image

MAX_IMAGE_EDGE = 1600


def read_image(file_storage_bytes: bytes) -> np.ndarray:
    img = Image.open(io.BytesIO(file_storage_bytes))
    img = img.convert("RGBA")
    return np.array(img)


def to_rgb(arr: np.ndarray) -> np.ndarray:
    if arr.ndim == 2:
        return np.stack([arr, arr, arr], axis=-1)
    if arr.shape[2] == 4:
        return arr[:, :, :3]
    return arr[:, :, :3]


def resize_long_edge(arr: np.ndarray, max_edge: int = MAX_IMAGE_EDGE) -> np.ndarray:
    h, w = arr.shape[:2]
    scale = min(1.0, max_edge / max(h, w))
    if scale >= 1.0:
        return arr
    img = Image.fromarray(arr)
    img = img.resize((max(1, int(w * scale)), max(1, int(h * scale))), Image.Resampling.BILINEAR)
    return np.array(img)


def encode_png(arr: np.ndarray) -> bytes:
    if arr.dtype != np.uint8:
        arr = np.clip(arr, 0, 255).astype(np.uint8)
    img = Image.fromarray(arr)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def encode_png_b64(arr: np.ndarray) -> str:
    return base64.b64encode(encode_png(arr)).decode("ascii")


def decode_png_b64(data: str) -> np.ndarray:
    raw = base64.b64decode(data)
    return read_image(raw)


def to_base64_file(raw: bytes) -> str:
    return base64.b64encode(raw).decode("ascii")


def b64_to_file(data: str) -> bytes:
    if "," in data and data.strip().startswith("data:"):
        return base64.b64decode(data.split(",", 1)[1])
    return base64.b64decode(data)


def which(name: str) -> str | None:
    return shutil.which(name)


def tool_version(command: list[str], timeout: float = 4.0) -> str:
    import subprocess

    try:
        out = subprocess.run(
            command,
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )
        text = (out.stdout or out.stderr or "").strip().splitlines()
        return text[0][:160] if text else "installed"
    except Exception as exc:  # pragma: no cover
        return f"error: {exc}"


def ensure_dir(path: str) -> Path:
    p = Path(path).expanduser()
    p.mkdir(parents=True, exist_ok=True)
    return p


def cleanup_file(path: str) -> None:
    try:
        if os.path.exists(path):
            os.remove(path)
    except OSError:
        pass
