"""Local model and dependency manager for the OmniVision Tool Hub.

Lists real tools, packages and model checkpoints with honest install state, measured
on-disk size, runtime/device requirements, source, license and install method.
Automatic installation is limited to an allowlist of pip packages and only starts
after the client sends an explicit ``confirm: true`` flag. Every install runs as a
background job with stage progress, a capped log and clear failure reporting.
"""
from __future__ import annotations

import importlib.metadata as importlib_metadata
import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import uuid
from pathlib import Path

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

router = APIRouter(prefix="/api/tools", tags=["tools-manager"])

REPO_ROOT = Path(__file__).resolve().parents[2]
JOB_TIMEOUT_SECONDS = 900
MAX_LOG_LINES = 240
MAX_SIZE_WALK_FILES = 30000


def _dir_size(path: Path) -> int | None:
    """Measured size on disk (bounded walk). None when the path is unavailable."""
    try:
        if path.is_file():
            return path.stat().st_size
        if not path.exists():
            return None
        total = 0
        seen = 0
        for root, _dirs, files in os.walk(path):
            for name in files:
                try:
                    total += (Path(root) / name).stat().st_size
                except OSError:
                    continue
                seen += 1
                if seen >= MAX_SIZE_WALK_FILES:
                    return total
        return total
    except OSError:
        return None


def _python_dist_version(dists: list[str]) -> tuple[str | None, str | None]:
    for dist in dists:
        try:
            return dist, importlib_metadata.version(dist)
        except Exception:
            continue
    return None, None


def _probe_python(dist: str | list[str], module: str, fallback_license: str) -> dict:
    dists = [dist] if isinstance(dist, str) else list(dist)
    mod_spec = None
    try:
        mod_spec = importlib.util.find_spec(module)
    except Exception:
        mod_spec = None
    dist_name, version = _python_dist_version(dists)
    if mod_spec is None and version is None:
        return {
            "installed": False,
            "version": None,
            "sizeBytes": None,
            "detail": f"Python module '{module}' is not importable in the engine interpreter.",
        }
    licensed = fallback_license
    size: int | None = None
    if mod_spec is not None and mod_spec.origin:
        size = _dir_size(Path(mod_spec.origin).parent)
    elif dist_name:
        try:
            dist_obj = importlib_metadata.distribution(dist_name)
            root = getattr(dist_obj, "_path", None)
            if root is not None:
                size = _dir_size(Path(root).parent)
        except Exception:
            size = None
    if version is None and mod_spec is not None:
        version = "installed (version metadata missing)"
    origin = mod_spec.origin if mod_spec is not None and mod_spec.origin else "metadata only"
    return {
        "installed": True,
        "version": version,
        "sizeBytes": size,
        "detail": f"{dist_name or module} is importable ({origin}).",
        "license": licensed,
    }


def _probe_binary(binary: str, version_args: list[str], license_fallback: str) -> dict:
    found = shutil.which(binary) or shutil.which(binary + ".exe")
    if not found:
        return {
            "installed": False,
            "version": None,
            "sizeBytes": None,
            "detail": f"Executable '{binary}' was not found on PATH.",
        }
    version: str | None = None
    try:
        out = subprocess.run([found, *version_args], capture_output=True, text=True, timeout=6, check=False)
        raw = ((out.stdout or "") + "\n" + (out.stderr or "")).strip()
        first = raw.splitlines()[0] if raw else ""
        match = re.search(r"(\d+\.\d+(?:\.\d+)*)", first)
        if match:
            version = match.group(1)
        elif first:
            version = first[:60]
    except Exception:
        version = "installed (version probe failed)"
    try:
        resolved = Path(found).resolve()
        size = resolved.stat().st_size
    except OSError:
        size = None
    return {
        "installed": True,
        "version": version,
        "sizeBytes": size,
        "detail": found,
        "license": license_fallback,
    }


def _probe_node_package(package: str) -> dict:
    pkg_dir = REPO_ROOT / "node_modules" / package
    manifest = pkg_dir / "package.json"
    if not manifest.is_file():
        return {
            "installed": False,
            "version": None,
            "sizeBytes": None,
            "detail": f"Node package '{package}' is not present in node_modules.",
        }
    version = None
    license_value = "Unknown"
    try:
        data = json.loads(manifest.read_text(encoding="utf-8"))
        if isinstance(data.get("version"), str):
            version = data["version"]
        if isinstance(data.get("license"), str) and data["license"].strip():
            license_value = data["license"].strip()
        elif isinstance(data.get("license"), dict) and isinstance(data["license"].get("type"), str):
            license_value = data["license"]["type"]
    except Exception:
        pass
    return {
        "installed": True,
        "version": version,
        "sizeBytes": _dir_size(pkg_dir),
        "detail": f"Installed in node_modules ({package}).",
        "license": license_value,
    }


def _probe_model(relative_paths: list[str]) -> dict:
    for rel in relative_paths:
        candidate = REPO_ROOT / rel
        if candidate.is_file():
            return {
                "installed": True,
                "version": "local checkpoint",
                "sizeBytes": candidate.stat().st_size,
                "detail": f"Checkpoint present at {rel}.",
            }
    return {
        "installed": False,
        "version": None,
        "sizeBytes": None,
        "detail": "Checkpoint is not present in the repository; no automatic download is configured.",
    }


PIP_SPECS = {
    "opencv-python-headless": ["opencv-python-headless", "opencv-python", "opencv-contrib-python"],
    "pillow": ["pillow"],
    "numpy": ["numpy"],
    "pymupdf": ["PyMuPDF"],
    "pypdf": ["pypdf"],
    "scikit-image": ["scikit-image"],
    "onnxruntime": ["onnxruntime"],
    "torch": ["torch"],
    "ultralytics": ["ultralytics"],
}

CATALOG: list[dict] = [
    {
        "id": "opencv-python",
        "name": "OpenCV (Python)",
        "kind": "library",
        "probe": {"type": "python", "dist": PIP_SPECS["opencv-python-headless"], "module": "cv2"},
        "runtime": f"Python {sys.version_info.major}.{sys.version_info.minor} (engine interpreter)",
        "device": "CPU",
        "source": "https://pypi.org/project/opencv-python-headless/",
        "license": "Apache-2.0",
        "install": {"method": "pip", "spec": "opencv-python-headless", "auto": True, "requiresNetwork": True, "requiresAdmin": False},
    },
    {
        "id": "pillow",
        "name": "Pillow",
        "kind": "library",
        "probe": {"type": "python", "dist": ["pillow"], "module": "PIL"},
        "runtime": f"Python {sys.version_info.major}.{sys.version_info.minor} (engine interpreter)",
        "device": "CPU",
        "source": "https://pypi.org/project/pillow/",
        "license": "MIT-CMU",
        "install": {"method": "pip", "spec": "pillow", "auto": True, "requiresNetwork": True, "requiresAdmin": False},
    },
    {
        "id": "numpy",
        "name": "NumPy",
        "kind": "library",
        "probe": {"type": "python", "dist": ["numpy"], "module": "numpy"},
        "runtime": f"Python {sys.version_info.major}.{sys.version_info.minor} (engine interpreter)",
        "device": "CPU",
        "source": "https://pypi.org/project/numpy/",
        "license": "BSD-3-Clause",
        "install": {"method": "pip", "spec": "numpy", "auto": True, "requiresNetwork": True, "requiresAdmin": False},
    },
    {
        "id": "pymupdf",
        "name": "PyMuPDF",
        "kind": "library",
        "probe": {"type": "python", "dist": ["PyMuPDF"], "module": "fitz"},
        "runtime": f"Python {sys.version_info.major}.{sys.version_info.minor} (engine interpreter)",
        "device": "CPU",
        "source": "https://pypi.org/project/PyMuPDF/",
        "license": "AGPL-3.0",
        "install": {"method": "pip", "spec": "PyMuPDF", "auto": True, "requiresNetwork": True, "requiresAdmin": False},
    },
    {
        "id": "pypdf",
        "name": "pypdf",
        "kind": "library",
        "probe": {"type": "python", "dist": ["pypdf"], "module": "pypdf"},
        "runtime": f"Python {sys.version_info.major}.{sys.version_info.minor} (engine interpreter)",
        "device": "CPU",
        "source": "https://pypi.org/project/pypdf/",
        "license": "BSD-3-Clause",
        "install": {"method": "pip", "spec": "pypdf", "auto": True, "requiresNetwork": True, "requiresAdmin": False},
    },
    {
        "id": "scikit-image",
        "name": "scikit-image",
        "kind": "library",
        "probe": {"type": "python", "dist": ["scikit-image"], "module": "skimage"},
        "runtime": f"Python {sys.version_info.major}.{sys.version_info.minor} (engine interpreter)",
        "device": "CPU",
        "source": "https://pypi.org/project/scikit-image/",
        "license": "BSD-3-Clause",
        "install": {"method": "pip", "spec": "scikit-image", "auto": True, "requiresNetwork": True, "requiresAdmin": False},
    },
    {
        "id": "onnxruntime",
        "name": "ONNX Runtime",
        "kind": "library",
        "probe": {"type": "python", "dist": ["onnxruntime"], "module": "onnxruntime"},
        "runtime": f"Python {sys.version_info.major}.{sys.version_info.minor} (engine interpreter)",
        "device": "CPU (GPU provider not bundled)",
        "source": "https://pypi.org/project/onnxruntime/",
        "license": "MIT",
        "install": {"method": "pip", "spec": "onnxruntime", "auto": True, "requiresNetwork": True, "requiresAdmin": False},
    },
    {
        "id": "pytorch",
        "name": "PyTorch",
        "kind": "library",
        "probe": {"type": "python", "dist": ["torch"], "module": "torch"},
        "runtime": f"Python {sys.version_info.major}.{sys.version_info.minor} (engine interpreter)",
        "device": "CPU / CUDA when the installed build provides it",
        "source": "https://pypi.org/project/torch/",
        "license": "BSD-3-Clause",
        "install": {"method": "pip", "spec": "torch", "auto": True, "requiresNetwork": True, "requiresAdmin": False, "large": True},
    },
    {
        "id": "ultralytics",
        "name": "Ultralytics YOLO",
        "kind": "library",
        "probe": {"type": "python", "dist": ["ultralytics"], "module": "ultralytics"},
        "runtime": f"Python {sys.version_info.major}.{sys.version_info.minor} + PyTorch",
        "device": "CPU / GPU optional",
        "source": "https://pypi.org/project/ultralytics/",
        "license": "AGPL-3.0",
        "install": {"method": "pip", "spec": "ultralytics", "auto": True, "requiresNetwork": True, "requiresAdmin": False, "large": True},
    },
    {
        "id": "ffmpeg",
        "name": "FFmpeg",
        "kind": "binary",
        "probe": {"type": "binary", "binary": "ffmpeg", "args": ["-version"]},
        "runtime": "Windows PATH executable",
        "device": "CPU",
        "source": "https://ffmpeg.org/",
        "license": "GPL-2.0-or-later (build dependent)",
        "install": {"method": "manual", "command": "winget install Gyan.FFmpeg", "auto": False, "requiresNetwork": True, "requiresAdmin": False},
    },
    {
        "id": "tesseract-cli",
        "name": "Tesseract OCR (CLI)",
        "kind": "binary",
        "probe": {"type": "binary", "binary": "tesseract", "args": ["--version"]},
        "runtime": "Windows PATH executable",
        "device": "CPU",
        "source": "https://github.com/UB-Mannheim/tesseract/wiki",
        "license": "Apache-2.0",
        "install": {"method": "manual", "command": "winget install UB-Mannheim.TesseractOCR", "auto": False, "requiresNetwork": True, "requiresAdmin": False},
    },
    {
        "id": "tesseract-js",
        "name": "Tesseract.js",
        "kind": "browser-package",
        "probe": {"type": "node", "package": "tesseract.js"},
        "runtime": "Browser WebAssembly worker (bundled in node_modules)",
        "device": "Browser CPU",
        "source": "https://www.npmjs.com/package/tesseract.js",
        "license": "Apache-2.0",
        "install": {"method": "bundled", "command": "npm install tesseract.js", "auto": False, "requiresNetwork": True, "requiresAdmin": False},
    },
    {
        "id": "background-removal",
        "name": "@imgly/background-removal",
        "kind": "browser-package",
        "probe": {"type": "node", "package": "@imgly/background-removal"},
        "runtime": "Browser WebAssembly worker (bundled in node_modules)",
        "device": "Browser CPU",
        "source": "https://www.npmjs.com/package/@imgly/background-removal",
        "license": "See package LICENSE.md",
        "install": {"method": "bundled", "command": "npm install @imgly/background-removal", "auto": False, "requiresNetwork": True, "requiresAdmin": False},
    },
    {
        "id": "model-raft",
        "name": "RAFT optical flow checkpoint",
        "kind": "model",
        "probe": {"type": "model", "paths": ["models/raft_small.pth", "backend/models/raft_small.pth", "models/raft-sintel.pth"]},
        "runtime": "Python + PyTorch (flow-raft domain op returns 409 until a checkpoint is installed)",
        "device": "CPU (GPU optional)",
        "source": "https://github.com/princeton-vl/RAFT",
        "license": "BSD-3-Clause",
        "install": {"method": "manual", "command": "Download the RAFT checkpoint manually and place it under models/raft_small.pth", "auto": False, "requiresNetwork": True, "requiresAdmin": False},
    },
]


def _probe_entry(entry: dict) -> dict:
    probe = entry["probe"]
    if probe["type"] == "python":
        result = _probe_python(probe["dist"], probe["module"], entry["license"])
    elif probe["type"] == "binary":
        result = _probe_binary(probe["binary"], probe["args"], entry["license"])
    elif probe["type"] == "node":
        result = _probe_node_package(probe["package"])
    elif probe["type"] == "model":
        result = _probe_model(probe["paths"])
    else:
        result = {"installed": False, "version": None, "sizeBytes": None, "detail": "Unknown probe type."}
    install = entry["install"]
    if result.get("installed"):
        status = "installed"
    elif install.get("auto"):
        status = "not_installed"
    else:
        status = "manual"
    if install.get("method") == "pip":
        command = f"{sys.executable} -m pip install {install['spec']}"
    else:
        command = install.get("command", "")
    return {
        "id": entry["id"],
        "name": entry["name"],
        "kind": entry["kind"],
        "installed": bool(result.get("installed")),
        "status": status,
        "version": result.get("version"),
        "sizeBytes": result.get("sizeBytes"),
        "detail": result.get("detail", ""),
        "runtime": entry["runtime"],
        "device": entry["device"],
        "source": entry["source"],
        "license": result.get("license") or entry["license"],
        "install": {
            "method": install.get("method", "manual"),
            "command": command,
            "auto": bool(install.get("auto")),
            "requiresNetwork": bool(install.get("requiresNetwork")),
            "requiresAdmin": bool(install.get("requiresAdmin")),
            "large": bool(install.get("large", False)),
        },
    }


def _find_entry(tool_id: str) -> dict | None:
    for entry in CATALOG:
        if entry["id"] == tool_id:
            return entry
    return None


@router.get("/catalog")
def catalog() -> dict:
    tools = [_probe_entry(entry) for entry in CATALOG]
    installed = sum(1 for tool in tools if tool["installed"])
    return {
        "ok": True,
        "generatedAt": time.time(),
        "total": len(tools),
        "installed": installed,
        "autoInstallable": sum(1 for tool in tools if tool["install"]["auto"]),
        "tools": tools,
    }


class InstallRequest(BaseModel):
    id: str
    confirm: bool = False


_jobs: dict[str, dict] = {}
_jobs_lock = threading.Lock()
_active_by_tool: dict[str, str] = {}

STAGE_PATTERNS: list[tuple[re.Pattern[str], str, float]] = [
    (re.compile(r"^(Collecting|Downloading|Using cached|Obtaining)\b", re.I), "downloading packages", 0.35),
    (re.compile(r"^(Building wheels|Building wheel|Preparing metadata)\b", re.I), "building packages", 0.6),
    (re.compile(r"^(Installing collected packages|Successfully built)\b", re.I), "installing packages", 0.8),
    (re.compile(r"^Successfully installed\b", re.I), "verifying installation", 0.95),
]


def _job_snapshot(job: dict) -> dict:
    with _jobs_lock:
        return {**job, "log": list(job["log"])}


def _update_job(job_id: str, **patch) -> None:
    with _jobs_lock:
        job = _jobs.get(job_id)
        if job is not None:
            job.update(patch)


def _run_install_job(job_id: str, entry: dict) -> None:
    spec = entry["install"]["spec"]
    command = [sys.executable, "-m", "pip", "install", "--disable-pip-version-check", "--no-input", spec]
    log: list[str] = []

    def append(line: str) -> None:
        line = line.rstrip()
        if not line:
            return
        with _jobs_lock:
            job = _jobs.get(job_id)
            if job is None:
                return
            job["log"].append(line[:400])
            if len(job["log"]) > MAX_LOG_LINES:
                del job["log"][: len(job["log"]) - MAX_LOG_LINES]

    _update_job(job_id, status="running", stage="starting pip", progress=0.05, command=" ".join(command))
    append("$ " + " ".join(command))
    try:
        proc = subprocess.Popen(
            command,
            cwd=str(REPO_ROOT),
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
        )
    except Exception as exc:  # noqa: BLE001
        _update_job(job_id, status="failed", stage="failed to start", progress=1.0, error=f"Could not start pip: {exc}", finishedAt=time.time())
        _release_tool(entry["id"], job_id)
        return

    deadline = time.time() + JOB_TIMEOUT_SECONDS
    last_stage = "starting pip"
    last_progress = 0.05
    timed_out = False
    assert proc.stdout is not None
    try:
        for raw_line in proc.stdout:
            line = raw_line.strip()
            append(line)
            for pattern, stage, progress in STAGE_PATTERNS:
                if pattern.search(line):
                    last_stage = stage
                    last_progress = max(last_progress, progress)
                    _update_job(job_id, stage=stage, progress=last_progress)
                    break
            if time.time() > deadline and proc.poll() is None:
                timed_out = True
                proc.kill()
                break
        return_code = proc.wait(timeout=15)
    except Exception as exc:  # noqa: BLE001
        try:
            proc.kill()
        except Exception:
            pass
        _update_job(job_id, status="failed", stage="failed", progress=1.0, error=f"Install process error: {exc}", finishedAt=time.time())
        _release_tool(entry["id"], job_id)
        return

    if timed_out:
        append(f"Install timed out after {JOB_TIMEOUT_SECONDS} seconds; pip was stopped.")
        _update_job(
            job_id,
            status="failed",
            stage="timed out",
            progress=1.0,
            exitCode=return_code,
            error=f"Install timed out after {JOB_TIMEOUT_SECONDS} seconds.",
            finishedAt=time.time(),
        )
        _release_tool(entry["id"], job_id)
        return

    if return_code != 0:
        tail = ""
        with _jobs_lock:
            lines = _jobs.get(job_id, {}).get("log", [])
            tail = lines[-1] if lines else ""
        _update_job(
            job_id,
            status="failed",
            stage="failed",
            progress=1.0,
            exitCode=return_code,
            error=f"pip exited with code {return_code}: {tail}"[:400],
            finishedAt=time.time(),
        )
        _release_tool(entry["id"], job_id)
        return

    after = _probe_entry(entry)
    if after["installed"]:
        append(f"Installed {entry['name']} {after['version'] or ''}".strip())
        _update_job(
            job_id,
            status="done",
            stage="installed",
            progress=1.0,
            exitCode=0,
            version=after["version"],
            finishedAt=time.time(),
        )
    else:
        _update_job(
            job_id,
            status="failed",
            stage="verification failed",
            progress=1.0,
            exitCode=0,
            error="pip finished but the tool still cannot be imported by the engine interpreter.",
            finishedAt=time.time(),
        )
    _release_tool(entry["id"], job_id)


def _release_tool(tool_id: str, job_id: str) -> None:
    with _jobs_lock:
        if _active_by_tool.get(tool_id) == job_id:
            del _active_by_tool[tool_id]


@router.post("/install")
def install(req: InstallRequest) -> dict:
    entry = _find_entry(req.id)
    if entry is None:
        raise HTTPException(status_code=404, detail=f"Unknown tool id '{req.id}'.")
    current = _probe_entry(entry)
    if current["installed"]:
        raise HTTPException(status_code=409, detail=f"{entry['name']} is already installed.")
    if not entry["install"].get("auto"):
        raise HTTPException(
            status_code=400,
            detail=(
                f"{entry['name']} cannot be installed automatically by the engine. "
                f"User action required: {entry['install'].get('command', 'install manually')}"
            ),
        )
    if not req.confirm:
        raise HTTPException(
            status_code=400,
            detail="Explicit user confirmation is required before starting an installation (send confirm: true).",
        )
    with _jobs_lock:
        active_id = _active_by_tool.get(entry["id"])
        if active_id and active_id in _jobs and _jobs[active_id]["status"] == "running":
            return {"ok": True, "reused": True, "job": _job_snapshot(_jobs[active_id])}
        job_id = uuid.uuid4().hex[:12]
        job = {
            "id": job_id,
            "toolId": entry["id"],
            "toolName": entry["name"],
            "status": "running",
            "stage": "queued",
            "progress": 0.0,
            "command": "",
            "log": [],
            "error": None,
            "exitCode": None,
            "startedAt": time.time(),
            "finishedAt": None,
            "timeoutSeconds": JOB_TIMEOUT_SECONDS,
        }
        _jobs[job_id] = job
        _active_by_tool[entry["id"]] = job_id
    threading.Thread(target=_run_install_job, args=(job_id, entry), daemon=True).start()
    return {"ok": True, "reused": False, "job": _job_snapshot(job)}


@router.get("/install/{job_id}")
def install_status(job_id: str) -> dict:
    with _jobs_lock:
        job = _jobs.get(job_id)
        if job is None:
            raise HTTPException(status_code=404, detail=f"Unknown install job '{job_id}'.")
        return {"ok": True, "job": {**job, "log": list(job["log"])}}
