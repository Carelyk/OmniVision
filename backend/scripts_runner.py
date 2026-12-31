"""Sandboxed Python script execution for custom OpenCV / Pillow kernels.

User code receives ``image`` (PIL RGB image), ``cv2``, ``np`` and ``pil`` and must
either mutate ``image`` in place or return a new PIL image. Imports are limited to
an allowlist and dangerous builtins are removed.
"""
from __future__ import annotations

import io
from typing import Any

ALLOWED_MODULES = {"math", "statistics", "colorsys", "random", "base64", "json"}

FORBIDDEN_NAMES = {
    "open", "eval", "exec", "compile", "__import__", "input", "breakpoint", "help",
    "globals", "locals", "vars", "getattr", "setattr", "delattr", "memoryview",
}


def _safe_import(name: str, globals=None, locals=None, fromlist=(), level=0):
    root = name.split(".")[0]
    if root not in ALLOWED_MODULES:
        raise ImportError(f"Import of '{name}' is not allowed in script kernels")
    return __import__(name, globals, locals, fromlist, level)


def _safe_builtins() -> dict[str, Any]:
    import builtins

    safe = {name: value for name, value in vars(builtins).items() if name not in FORBIDDEN_NAMES}
    safe["__import__"] = _safe_import
    return safe


def run_python_script(code: str, png_bytes: bytes) -> dict:
    import cv2
    import numpy as np
    from PIL import Image

    if not code.strip():
        raise ValueError("Script source is empty")
    if len(code) > 40000:
        raise ValueError("Script source is too long (40 KB limit)")

    image = Image.open(io.BytesIO(png_bytes)).convert("RGB")
    namespace: dict[str, Any] = {
        "__builtins__": _safe_builtins(),
        "image": image,
        "cv2": cv2,
        "np": np,
        "pil": Image,
    }
    compiled = compile(code, "<omnivision-script>", "exec")
    exec(compiled, namespace)  # noqa: S102 - sandboxed namespace, allowlisted imports

    result = namespace.get("result")
    output = result if isinstance(result, Image.Image) else namespace.get("image")
    if not isinstance(output, Image.Image):
        raise ValueError("Script left no PIL image in `image` or `result`")
    buf = io.BytesIO()
    output.convert("RGB").save(buf, "PNG")
    return {
        "png_bytes": buf.getvalue(),
        "width": output.width,
        "height": output.height,
        "note": f"script output {output.width}x{output.height}",
    }
