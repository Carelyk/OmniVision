# OmniVision

OmniVision is a local-first modular monolith for image, glyph, document, PDF and motion workflows. It ships a Next.js 16 frontend (port 23004) and a Python FastAPI compute engine (port 23005), both bound to `127.0.0.1`. Everything runs on your machine; no cloud keys are required.

## Phases 1 - 10

- Phase 1 - Shell: segment registry, top navbar, universal asset tray, command palette, dark/light theme.
- Phase 2 - PixelGlyph: image to Braille / ASCII glyph studio, edit tools, dithering, palettes, exports.
- Phase 3 - Tone, Frequency, Features & Seg: tones, FFT, edges, segmentation panels.
- Phase 4 - DocScan & OCR: Tesseract OCR, PDF page rendering, text export.
- Phase 5 - Motion & 3D Domain: optical flow, frame differencing, tracking ops.
- Phase 6 - Obsidian Vault Bridge, Headless CLI, Privacy Scrubber: save notes + attachments to an Obsidian vault, run presets/recipes from the CLI, strip image/PDF metadata.
- Phase 7 - Live Capture and Loop Export: `getUserMedia` webcam and `getDisplayMedia` screen/region capture into live Braille/ASCII glyphs or block-matching optical flow tracking, plus animated GIF (pure TypeScript encoder) and WebM (`MediaRecorder`) loop export.
- Phase 8 - Local RAG: SQLite FTS5 + hashed bag-of-words vector index over Obsidian notes and PDFs (`backend/rag.py`, `/api/rag/*`), "Ask Your Vault & PDFs" panel inside PDF Suite with clickable page/note citations.
- Phase 9 - Script Nodes: embedded JavaScript pixel kernel editor (Web Worker) and Python OpenCV/Pillow script editor (FastAPI, sandboxed allowlist), saveable as reusable Recipe Builder nodes.
- Phase 10 - Workspace and Profiler: `.omnivision` workspace save/load (active segment, tray, recipes, undo/redo stacks), IndexedDB autosave + auto-recovery, Performance Profiler HUD (canvas FPS, filter latency, active compute tier).

## Architecture

```
modules/
  shared-core/      types, store, bridges, UI primitives (only shared imports allowed)
  seg-01-pixelglyph/
  seg-02-tone-frequency/
  seg-03-features-seg/
  seg-04-docscan-ocr/
  seg-05-motion-3d-domain/
  seg-06-tool-hub/
  seg-07-pdf-suite/
workers/            glyph.worker.ts, vision.worker.ts, pdf-doc.worker.ts, kernel.worker.ts
backend/
  main.py           FastAPI app, routers
  routers/          vision, domain, pdf, privacy, obsidian, automation, rag, scripts, health
  rag.py            SQLite FTS5 + hashed-vector retrieval store
  scripts_runner.py sandboxed Python script kernels
  presets.py        headless presets + recipe runners
  cli.py            headless CLI
  .omnivision_rag.db   local RAG index (created at runtime)
  .omnivision_settings.json  vault path config (created at runtime)
```

Rules: modules never import each other directly; all shared code lives in `modules/shared-core/`. `app/` stays thin and only mounts `AppShell`. No stubs or placeholders.

## Prerequisites

- Node.js with Bun (`bun install` in the repo root).
- Python 3.12 with `pip install -r backend/requirements.txt` (FastAPI, uvicorn, OpenCV, numpy, Pillow, pymupdf, pypdf, pytesseract, rembg).
- Optional: Obsidian desktop with a vault, for the Vault Bridge and RAG indexing.

## Run

Backend (port 23005):

```powershell
cd C:\Users\User\Downloads\Project\PixelGlyph\backend
python -m uvicorn main:app --host 127.0.0.1 --port 23005
```

Frontend (port 23004):

```powershell
cd C:\Users\User\Downloads\Project\PixelGlyph
bun run dev
```

Production build: `bun run build` then `bun run start`.

Checks: `bun run typecheck`, `bun run lint`, `python -m compileall -q backend`.

## Obsidian setup

1. Start the backend and open the top navbar Hard Drive icon (Obsidian Vault Bridge).
2. The engine auto-detects `~/Documents/Obsidian Vault`, or you can set a vault path manually, or export `OMNIVISION_VAULT` before starting the backend.
3. Notes are written with YAML frontmatter and unique filenames (existing notes are never overwritten). Attachments go to `<Vault>/attachments/` and are embedded with `![[filename]]`. The UI offers `obsidian://open` deep links.
4. "Save to Obsidian" buttons live in PixelGlyph, DocScan & OCR, PDF Suite Security & AI, and the Vault drawer.

## Headless CLI

```powershell
cd C:\Users\User\Downloads\Project\PixelGlyph\backend
python cli.py --list
python cli.py strip-metadata --input image.jpg --out ./out
python cli.py compress-pdf --input doc.pdf --out ./out
python cli.py recipe --recipe ./recipe.json --input image.png --out ./out
```

Presets: `compress-pdf`, `ocr-pdf`, `remove-bg`, `strip-metadata`, `save-to-obsidian`. `recipe` accepts a saved Recipe JSON (`{ name, steps: [{ op, params }] }`); `python-script` steps run on the server, JS kernel steps run in the browser Script Editor.

## Ports

| Service | Port |
| --- | --- |
| Frontend (Next.js) | 23004 |
| Backend (FastAPI) | 23005 |

## License

Internal project. No license file is shipped.
