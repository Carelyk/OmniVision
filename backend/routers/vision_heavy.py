"""Heavy client-offload endpoint: server-side OpenCV/scikit-image operations.

All endpoints receive JSON bodies with base64-encoded PNGs to stay portable.
"""
from __future__ import annotations

import base64
import io

import cv2
import numpy as np
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

router = APIRouter(prefix="/api/vision", tags=["vision"])


class ImageRequest(BaseModel):
    image_b64: str
    params: dict | None = None


def _decode(image_b64: str) -> np.ndarray:
    raw = image_b64.split(",", 1)[1] if "," in image_b64 and image_b64.strip().startswith("data:") else image_b64
    arr = np.frombuffer(base64.b64decode(raw), np.uint8)
    img = cv2.imdecode(arr, cv2.IMREAD_UNCHANGED)
    if img is None:
        raise HTTPException(status_code=400, detail="Invalid image data")
    return img


def _encode(img: np.ndarray) -> str:
    ok, buf = cv2.imencode(".png", img)
    if not ok:
        raise HTTPException(status_code=500, detail="Failed to encode image")
    return base64.b64encode(buf.tobytes()).decode("ascii")


@router.post("/ops")
def run_op(req: ImageRequest) -> dict:
    """Dispatch a named OpenCV/skimage operation."""
    img = _decode(req.image_b64)
    params = req.params or {}
    op = params.get("op", "grayscale")
    result = img
    try:
        if op == "grayscale":
            result = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY if img.ndim == 3 else cv2.COLOR_GRAY2GRAY)
        elif op == "canny":
            gray = _ensure_gray(img)
            low = int(params.get("low", 80))
            high = int(params.get("high", 180))
            result = cv2.Canny(gray, low, high)
        elif op == "sobel":
            gray = _ensure_gray(img)
            dx = int(params.get("dx", 1))
            dy = int(params.get("dy", 0))
            ksize = int(params.get("ksize", 3))
            result = cv2.convertScaleAbs(cv2.Sobel(gray, cv2.CV_64F, dx, dy, ksize=ksize))
        elif op == "laplacian":
            gray = _ensure_gray(img)
            result = cv2.convertScaleAbs(cv2.Laplacian(gray, cv2.CV_64F))
        elif op == "gaussian_blur":
            sigma = float(params.get("sigma", 1.5))
            result = cv2.GaussianBlur(img, (0, 0), sigmaX=sigma)
        elif op == "median_blur":
            k = int(params.get("ksize", 5)) | 1
            result = cv2.medianBlur(img, k)
        elif op == "bilateral":
            d = int(params.get("d", 9))
            sc = float(params.get("sigma_color", 75))
            ss = float(params.get("sigma_space", 75))
            result = cv2.bilateralFilter(img, d, sc, ss)
        elif op == "unsharp":
            sigma = float(params.get("sigma", 1.5))
            amount = float(params.get("amount", 1.2))
            blurred = cv2.GaussianBlur(img, (0, 0), sigmaX=sigma)
            result = cv2.addWeighted(img, 1 + amount, blurred, -amount, 0)
        elif op == "threshold_otsu":
            gray = _ensure_gray(img)
            _, result = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
        elif op == "threshold_adaptive":
            gray = _ensure_gray(img)
            block = int(params.get("block", 31)) | 1
            c = float(params.get("c", 5))
            result = cv2.adaptiveThreshold(gray, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY, block, c)
        elif op == "invert":
            result = cv2.bitwise_not(img)
        elif op == "gamma":
            gamma = max(0.05, float(params.get("gamma", 1.0)))
            lut = np.array([((i / 255.0) ** gamma) * 255 for i in range(256)], dtype=np.uint8)
            result = cv2.LUT(img, lut)
        elif op == "oriented_gabor":
            gray = _ensure_gray(img).astype(np.float32) / 255.0
            sigma = float(params.get("sigma", 4.0))
            theta = float(params.get("theta", 0.0))
            lambd = float(params.get("lambd", 10.0))
            gamma = float(params.get("gamma", 0.5))
            kernel = cv2.getGaborKernel((21, 21), sigma, theta, lambd, gamma, 0, ktype=cv2.CV_32F)
            filtered = cv2.filter2D(gray, cv2.CV_32F, kernel)
            result = (np.clip(filtered, 0, 1) * 255).astype(np.uint8)
        elif op == "morph_erode":
            k = int(params.get("ksize", 3)) | 1
            result = cv2.erode(img, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))
        elif op == "morph_dilate":
            k = int(params.get("ksize", 3)) | 1
            result = cv2.dilate(img, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (k, k)))
        elif op == "watershed_markers":
            gray = _ensure_gray(img)
            _, markers = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
            result = cv2.applyColorMap((markers // 8).astype(np.uint8), cv2.COLORMAP_JET)
        elif op == "slic":
            from skimage.segmentation import slic

            rgb = cv2.cvtColor(img, cv2.COLOR_BGR2RGB) if img.ndim == 3 else cv2.cvtColor(img, cv2.COLOR_GRAY2RGB)
            n = int(params.get("segments", 60))
            labels = slic(rgb, n_segments=n, compactness=10.0, start_label=0)
            result = cv2.applyColorMap((labels % 256).astype(np.uint8), cv2.COLORMAP_TURBO)
        elif op == "grabcut":
            rgb = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
            mask = np.zeros(rgb.shape[:2], np.uint8)
            rect = params.get("rect")
            if rect:
                x, y, w, h = [int(v) for v in rect]
            else:
                h0, w0 = rgb.shape[:2]
                x, y, w, h = int(w0 * 0.1), int(h0 * 0.1), int(w0 * 0.8), int(h0 * 0.8)
            bgd = np.zeros((1, 65), np.float64)
            fgd = np.zeros((1, 65), np.float64)
            cv2.grabCut(img, mask, (x, y, w, h), bgd, fgd, 3, cv2.GC_INIT_WITH_RECT)
            fg = np.where((mask == 2) | (mask == 0), 0, 1).astype(np.uint8)
            result = img * fg[:, :, None]
        elif op == "inpaint":
            gray = _ensure_gray(img)
            mask = (gray < 40).astype(np.uint8) * 255
            radius = int(params.get("radius", 3))
            result = cv2.inpaint(img, mask, radius, cv2.INPAINT_TELEA)
        elif op == "nlmeans":
            h = float(params.get("h", 10))
            result = cv2.fastNlMeansDenoisingColored(img, None, h, h, 7, 21) if img.ndim == 3 else cv2.fastNlMeansDenoising(img, None, h)
        elif op == "fft_spectrum":
            gray = _ensure_gray(img).astype(np.float32)
            f = np.fft.fftshift(np.fft.fft2(gray))
            mag = np.log(1 + np.abs(f))
            mag = cv2.normalize(mag, None, 0, 255, cv2.NORM_MINMAX).astype(np.uint8)
            result = mag
        elif op == "dft_filter":
            gray = _ensure_gray(img).astype(np.float32)
            h, w = gray.shape
            dft = np.fft.fft2(gray)
            dft_shift = np.fft.fftshift(dft)
            cy, cx = h // 2, w // 2
            y, x = np.ogrid[:h, :w]
            radius = float(params.get("radius", 40))
            mode = params.get("mode", "lowpass")
            d = np.sqrt((x - cx) ** 2 + (y - cy) ** 2)
            mask = (d <= radius) if mode == "lowpass" else (d > radius)
            filtered = np.fft.ifftshift(dft_shift * mask)
            img_back = np.abs(np.fft.ifft2(filtered))
            result = np.clip(img_back, 0, 255).astype(np.uint8)
        elif op == "enhance_contrast":
            lab = cv2.cvtColor(img, cv2.COLOR_BGR2LAB)
            l, a, b = cv2.split(lab)
            clahe = cv2.createCLAHE(clipLimit=float(params.get("clip", 2.0)), tileGridSize=(8, 8))
            l2 = clahe.apply(l)
            result = cv2.cvtColor(cv2.merge((l2, a, b)), cv2.COLOR_LAB2BGR)
        elif op == "histogram_equalization":
            gray = _ensure_gray(img)
            result = cv2.equalizeHist(gray)
        elif op == "sharpen_conv":
            kernel = np.array(params.get("kernel", [[0, -1, 0], [-1, 5, -1], [0, -1, 0]]), dtype=np.float32)
            result = cv2.filter2D(img, -1, kernel)
        elif op == "stylize_edge":
            gray = _ensure_gray(img)
            edges = cv2.Canny(gray, 60, 160)
            result = cv2.cvtColor(edges, cv2.COLOR_GRAY2BGR)
        elif op == "rotate":
            angle = float(params.get("angle", 0))
            h, w = img.shape[:2]
            m = cv2.getRotationMatrix2D((w / 2, h / 2), angle, 1.0)
            result = cv2.warpAffine(img, m, (w, h), borderValue=(0, 0, 0))
        elif op == "resize_interp":
            scale = float(params.get("scale", 1.0))
            interp = str(params.get("interp", "bilinear"))
            table = {"nearest": cv2.INTER_NEAREST, "bilinear": cv2.INTER_LINEAR, "bicubic": cv2.INTER_CUBIC, "lanczos": cv2.INTER_LANCZOS4}
            h, w = img.shape[:2]
            result = cv2.resize(img, (max(1, int(w * scale)), max(1, int(h * scale))), interpolation=table.get(interp, cv2.INTER_LINEAR))
        elif op == "bilateral_cv2":
            result = cv2.bilateralFilter(img, 9, 75, 75)
        else:
            raise HTTPException(status_code=400, detail=f"Unknown op: {op}")
    except HTTPException:
        raise
    except Exception as exc:  # pragma: no cover
        raise HTTPException(status_code=500, detail=str(exc)) from exc
    return {"ok": True, "op": op, "image_b64": _encode(result)}


def _ensure_gray(img: np.ndarray) -> np.ndarray:
    if img.ndim == 2:
        return img
    if img.shape[2] == 4:
        return cv2.cvtColor(img, cv2.COLOR_BGRA2GRAY)
    return cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
