"""OmniVision - local FastAPI compute engine (127.0.0.1:23005).

Run from repository root:
    python backend/main.py
or:
    uvicorn backend.main:app --host 127.0.0.1 --port 23005
"""
from __future__ import annotations

import sys
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from routers import (  # noqa: E402
    automation,
    domain_3d,
    domain_ops,
    health,
    obsidian,
    pdf_ops,
    privacy,
    rag,
    scripts,
    table_ops,
    tool_manager,
    tools_hub,
    vision_heavy,
)

app = FastAPI(title="OmniVision Compute", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://127.0.0.1:23004",
        "http://localhost:23004",
        "http://127.0.0.1:23005",
    ],
    # Parallel local dev/preview ports (for example 23007, 23008) are still loopback only.
    allow_origin_regex=r"^http://(127\.0\.0\.1|localhost)(:\d+)?$",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["*"],
)

app.include_router(health.router)
app.include_router(vision_heavy.router)
app.include_router(pdf_ops.router)
app.include_router(domain_3d.router)
app.include_router(tools_hub.router)
app.include_router(tool_manager.router)
app.include_router(table_ops.router)
app.include_router(domain_ops.router)
app.include_router(obsidian.router)
app.include_router(privacy.router)
app.include_router(automation.router)
app.include_router(rag.router)
app.include_router(scripts.router)


@app.get("/")
def root() -> dict:
    return {"service": "omnivision-compute", "docs": "/docs", "health": "/health"}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=23005, log_level="info")
