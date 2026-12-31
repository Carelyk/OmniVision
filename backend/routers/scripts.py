"""Custom script kernel endpoints (Python OpenCV/Pillow execution)."""
from __future__ import annotations

import base64

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from scripts_runner import run_python_script

router = APIRouter(prefix="/api/scripts", tags=["scripts"])

DEFAULT_SCRIPT = """# image: PIL RGB image, cv2: OpenCV, np: numpy, pil: PIL.Image
arr = np.array(image)
gray = cv2.cvtColor(arr, cv2.COLOR_RGB2GRAY)
edges = cv2.Canny(gray, 80, 180)
image = pil.fromarray(edges).convert("RGB")
result = image
"""


class ScriptRequest(BaseModel):
    code: str
    image_b64: str


def _decode_image(raw: str) -> bytes:
    if "," in raw and raw.strip().startswith("data:"):
        raw = raw.split(",", 1)[1]
    try:
        return base64.b64decode(raw)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Invalid base64 image: {exc}") from exc


@router.get("/default")
def default_script() -> dict:
    return {"language": "python", "code": DEFAULT_SCRIPT}


@router.post("/run")
def run_script(req: ScriptRequest) -> dict:
    png = _decode_image(req.image_b64)
    try:
        out = run_python_script(req.code, png)
    except ImportError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except SyntaxError as exc:
        raise HTTPException(status_code=400, detail=f"Syntax error on line {exc.lineno}: {exc.msg}") from exc
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Script failed: {exc}") from exc
    return {
        "ok": True,
        "width": out["width"],
        "height": out["height"],
        "note": out["note"],
        "image_b64": base64.b64encode(out["png_bytes"]).decode("ascii"),
    }
