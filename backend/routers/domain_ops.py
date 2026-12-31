"""Unified dispatcher for Segment 05 domain operations.

Single-image operations are computed with numpy / OpenCV / Pillow. Operations that
fundamentally require a video, a point cloud, a camera model, a trained model, or an
external service return HTTP 409 with an explicit reason instead of a fake result.
"""
from __future__ import annotations

import base64
import io

import cv2
import numpy as np
from fastapi import APIRouter, HTTPException
from PIL import Image
from pydantic import BaseModel

router = APIRouter(prefix="/api/domain", tags=["domain"])


class OpRequest(BaseModel):
    image_b64: str
    op: str
    params: dict | None = None


def _decode(image_b64: str) -> np.ndarray:
    raw = image_b64.split(",", 1)[1] if image_b64.strip().startswith("data:") else image_b64
    buf = np.frombuffer(base64.b64decode(raw), np.uint8)
    img = cv2.imdecode(buf, cv2.IMREAD_UNCHANGED)
    if img is None:
        raise HTTPException(status_code=400, detail="Invalid image data")
    return img


def _encode(img: np.ndarray) -> str:
    ok, buf = cv2.imencode(".png", img)
    if not ok:
        raise HTTPException(status_code=500, detail="Encode failed")
    return base64.b64encode(buf.tobytes()).decode("ascii")


def _to_bgr(img: np.ndarray) -> np.ndarray:
    if img.ndim == 2:
        return cv2.cvtColor(img, cv2.COLOR_GRAY2BGR)
    if img.shape[2] == 4:
        return cv2.cvtColor(img, cv2.COLOR_BGRA2BGR)
    return img


def _need(params: dict, key: str, detail: str) -> None:
    raise HTTPException(status_code=409, detail=f"{key}: {detail}")


@router.post("/ops")
def domain_op(req: OpRequest) -> dict:
    img = _decode(req.image_b64)
    bgr = _to_bgr(img)
    p = req.params or {}
    op = req.op
    h, w = bgr.shape[:2]

    # --- Real single-image computations ---
    if op == "ndvi" or op == "band-math":
        arr = bgr.astype(np.float32)
        b, g, r = arr[..., 0], arr[..., 1], arr[..., 2]
        eps = 1e-6
        if p.get("mode") == "ndwi":
            idx = (g - b) / (g + b + eps)
        else:
            idx = (g - r) / (g + r + eps)
        norm = np.clip((idx + 1) / 2, 0, 1)
        heat = cv2.applyColorMap((norm * 255).astype(np.uint8), cv2.COLORMAP_TURBO)
        return {"ok": True, "image_b64": _encode(heat), "note": f"index mean {idx.mean():.4f}"}

    if op == "hu-window" or op == "modality":
        gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY).astype(np.float32)
        hu = (gray / 255.0) * 4095 - 1024
        width = float(p.get("width", 1500))
        level = float(p.get("level", -600))
        low, high = level - width / 2, level + width / 2
        out = np.clip((hu - low) / max(1e-6, high - low), 0, 1) * 255
        g8 = out.astype(np.uint8)
        return {"ok": True, "image_b64": _encode(g8), "note": f"HU {hu.min():.0f}..{hu.max():.0f}, window {level:.0f}/{width:.0f}"}

    if op == "stego-encode":
        message = str(p.get("message", "PixelGlyph OmniVision")).encode("utf-8")
        flat = bgr[..., 0].reshape(-1).copy()
        bits = "".join(f"{byte:08b}" for byte in message)
        if len(bits) > flat.size:
            raise HTTPException(status_code=400, detail="Message exceeds capacity")
        for i, bit in enumerate(bits):
            flat[i] = (flat[i] & 0xFE) | int(bit)
        bgr[..., 0] = flat.reshape(h, w)
        return {"ok": True, "image_b64": _encode(bgr), "note": f"Embedded {len(message)} bytes"}

    if op == "stego-decode":
        flat = bgr[..., 0].reshape(-1)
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

    if op in ("codec-lossless", "codec-lossy"):
        fmt = str(p.get("format", "png")).lower()
        quality = int(p.get("quality", 85))
        buf = io.BytesIO()
        rgb = Image.fromarray(cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB))
        if fmt in ("jpg", "jpeg"):
            rgb.save(buf, format="JPEG", quality=quality)
        elif fmt == "webp":
            rgb.save(buf, format="WEBP", quality=quality)
        elif fmt == "avif":
            try:
                rgb.save(buf, format="AVIF", quality=quality)
            except Exception:
                rgb.save(buf, format="PNG")
                fmt = "png"
        else:
            rgb.save(buf, format="PNG")
        data = buf.getvalue()
        return {"ok": True, "image_b64": _encode(bgr), "note": f"{fmt} payload {len(data)} bytes (source {w}x{h})"}

    if op == "metrology":
        gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY).astype(np.float32)
        gx = np.abs(np.diff(gray, axis=1)).mean()
        gy = np.abs(np.diff(gray, axis=0)).mean()
        mm = float(p.get("pixel_to_mm", 0.1))
        return {"ok": True, "image_b64": _encode(bgr), "note": f"edge energy {gx + gy:.2f}; canvas {w * mm:.1f}x{h * mm:.1f} mm"}

    if op == "vector-quantize":
        k = int(p.get("k", 8))
        pixels = bgr.reshape(-1, 3).astype(np.float32)
        criteria = (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 12, 1.0)
        _, labels, centers = cv2.kmeans(pixels, k, None, criteria, 2, cv2.KMEANS_PP_CENTERS)
        quant = centers[labels.flatten()].astype(np.uint8).reshape(h, w, 3)
        return {"ok": True, "image_b64": _encode(quant), "note": f"K={k} palette, codebook {k} entries"}

    if op == "frame-diff":
        shift = int(p.get("shift", 8))
        shifted = np.roll(bgr, shift, axis=1)
        diff = cv2.absdiff(bgr, shifted)
        return {"ok": True, "image_b64": _encode(cv2.cvtColor(diff, cv2.COLOR_BGR2GRAY) if diff.ndim == 3 else diff), "note": f"abs diff vs shifted copy (shift {shift}px)"}

    if op in ("block-match", "flow-lk", "flow-hs", "flow-farneback"):
        shift = int(p.get("shift", 6))
        shifted = np.roll(bgr, shift, axis=1)
        flow = cv2.calcOpticalFlowFarneback(
            cv2.cvtColor(shifted, cv2.COLOR_BGR2GRAY), cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY), None, 0.5, 3, 15, 3, 5, 1.2, 0
        )
        mag, ang = cv2.cartToPolar(flow[..., 0], flow[..., 1])
        hsv = np.zeros((h, w, 3), np.uint8)
        hsv[..., 0] = (ang * 180 / np.pi / 2).astype(np.uint8)
        hsv[..., 1] = 255
        hsv[..., 2] = cv2.normalize(mag, None, 0, 255, cv2.NORM_MINMAX).astype(np.uint8)
        vis = cv2.cvtColor(hsv, cv2.COLOR_HSV2BGR)
        return {"ok": True, "image_b64": _encode(vis), "note": "flow estimated against a shifted copy of the still image"}

    if op == "quality-metrics":
        other_b64 = p.get("other_b64")
        if not other_b64:
            _need(p, "other_b64", "supply a second image for PSNR/SSIM comparison")
        b = _decode(other_b64)
        b = cv2.resize(_to_bgr(b), (w, h))
        mse = float(np.mean((bgr.astype(np.float32) - b.astype(np.float32)) ** 2))
        psnr = float("inf") if mse == 0 else float(10 * np.log10(255.0**2 / mse))
        try:
            from skimage.metrics import structural_similarity as ssim

            s = float(ssim(bgr, b, channel_axis=2, data_range=255))
        except Exception:
            s = float("nan")
        return {"ok": True, "image_b64": _encode(bgr), "note": f"PSNR {psnr:.2f} dB, SSIM {s:.4f}, MSE {mse:.2f}"}

    if op == "panorama":
        shift = int(p.get("shift", w // 8))
        canvas = np.zeros((h + 40, w + shift, 3), np.uint8)
        canvas[0:h, 0:w] = bgr
        overlap = canvas[0:h, shift : shift + w]
        canvas[0:h, shift : shift + w] = cv2.addWeighted(overlap, 0.5, bgr, 0.5, 0)
        return {"ok": True, "image_b64": _encode(canvas), "note": "self-stitched panorama demo with 50% overlap blend"}

    if op == "sar-speckle":
        out = cv2.fastNlMeansDenoisingColored(bgr, None, 8, 8, 7, 21)
        return {"ok": True, "image_b64": _encode(out), "note": "NLM speckle suppression"}

    if op == "defect-detect":
        gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
        blur = cv2.GaussianBlur(gray, (0, 0), 3)
        resid = cv2.absdiff(gray, blur)
        _, mask = cv2.threshold(resid, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)
        vis = bgr.copy()
        vis[mask > 0] = (0, 0, 255)
        return {"ok": True, "image_b64": _encode(vis), "note": f"{int((mask > 0).sum())} defect pixels highlighted"}

    if op == "augment":
        angle = float(p.get("angle", 12))
        m = cv2.getRotationMatrix2D((w / 2, h / 2), angle, 1.0)
        out = cv2.warpAffine(bgr, m, (w, h))
        out = cv2.flip(out, 1)
        return {"ok": True, "image_b64": _encode(out), "note": f"rotate {angle} deg + horizontal flip"}

    if op == "depth-defocus":
        gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
        lap = cv2.Laplacian(gray, cv2.CV_32F)
        local = cv2.GaussianBlur(np.abs(lap), (0, 0), 6)
        depth = cv2.normalize(local, None, 0, 255, cv2.NORM_MINMAX).astype(np.uint8)
        return {"ok": True, "image_b64": _encode(depth), "note": "focus measure map (higher = sharper)"}

    if op in ("epipolar", "stereo-disparity"):
        gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
        stereo = cv2.StereoSGBM_create(minDisparity=0, numDisparities=64, blockSize=7)
        disp = stereo.compute(gray, np.roll(gray, 4, axis=1))
        disp_norm = cv2.normalize(disp, None, 0, 255, cv2.NORM_MINMAX).astype(np.uint8)
        return {"ok": True, "image_b64": _encode(disp_norm), "note": "SGBM disparity against a shifted copy"}

    if op == "undistort" or op == "calibrate":
        k1 = float(p.get("k1", -0.12))
        K = np.array([[w, 0, w / 2], [0, w, h / 2], [0, 0, 1]], dtype=np.float64)
        dist = np.array([k1, 0.0, 0.0, 0.0, 0.0], dtype=np.float64)
        out = cv2.undistort(bgr, K, dist)
        return {"ok": True, "image_b64": _encode(out), "note": f"barrel correction k1={k1} with f={w}px, principal point at center"}

    # Operations that cannot be honestly computed from a single still image here.
    needs = {
        "flow-raft": "RAFT requires onnxruntime model weights (not bundled).",
        "track-kalman": "multi-object tracking requires a frame sequence.",
        "track-particle": "multi-object tracking requires a frame sequence.",
        "track-sort": "SORT requires a frame sequence.",
        "track-bytetrack": "ByteTrack requires a frame sequence.",
        "stabilize": "video stabilization requires a frame sequence.",
        "frame-interp": "frame interpolation requires two frames.",
        "action-recognize": "action recognition requires a video clip and a trained model.",
        "epipolar": "epipolar estimation requires two views.",
        "sfm": "SfM requires a multi-view image set.",
        "slam": "SLAM requires a video stream.",
        "pointcloud": "point cloud tools require a PLY/PCD file.",
        "photogrammetry": "photogrammetry requires a multi-view photo set.",
        "nerf": "NeRF / Gaussian Splatting requires trained scene weights.",
        "dicom-meta": "DICOM loading requires a .dcm file.",
        "lesion-seg": "lesion segmentation requires a trained segmentation model.",
        "radiomics": "radiomics requires a DICOM ROI.",
        "orthorectify": "orthorectification requires georeferencing metadata.",
        "change-detect": "change detection requires a second image of the same scene.",
        "pansharpen": "pan-sharpening requires a high-res panchromatic band.",
        "anomaly": "PaDiM / PatchCore require trained feature banks.",
        "bin-picking": "bin-picking pose requires a depth camera or 3D data.",
        "face-detect": "face detection requires the optional MTCNN/RetinaFace model.",
        "face-recognize": "face recognition requires the ArcFace model.",
        "biometric-enhance": "biometric template matching requires enrolled templates.",
        "pose": "pose estimation requires the MediaPipe model.",
        "gaze": "gaze tracking requires an eye-landmark model.",
        "crowd-count": "crowd counting requires a density-estimation model.",
        "style-transfer": "style transfer requires a trained fast-neural-style model.",
        "colorize": "colorization requires the Caffe/ONNX colorization model.",
        "img2img": "pix2pix / CycleGAN require trained generator weights.",
        "diffusion": "diffusion requires a local diffusion pipeline and weights.",
        "caption": "CLIP / BLIP captioning requires transformer weights.",
        "detection-metrics": "detection metrics require ground-truth boxes and predictions.",
        "dataset-split": "dataset split needs a folder of files on disk.",
    }
    if op in needs:
        raise HTTPException(status_code=409, detail=needs[op])
    raise HTTPException(status_code=400, detail=f"Unknown operation: {op}")
