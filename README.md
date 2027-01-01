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

## Segment 01 - PixelGlyph Pro (ANSI, Block & TUI Art Studio)

- **Six glyph engines** switchable from the sub-header and the Glyph tab: `Braille` (2x4, 7 dithering modes), `Blocks` (1x2 half blocks with `▀ ▄ █ ░ ▒ ▓` and space), `Box Line` (Sobel gradient plus neighbour connectivity mapped to `─ │ ┌ ┐ └ ┘ ├ ┤ ┬ ┴ ┼ ╱ ╲`), `Letters`, `Numbers`, and `Symbols` (classic ramp, Directional Edge Flow, Custom Character Ramp). Background Cutoff and Treat Transparent as Empty apply across modes; mode-specific controls only appear when relevant, and switching modes never discards the source image or workspace state.
- **Editor tools** on the Edit tab: View/Pan, Add brush, Stamp, Erase, Flood Fill (4-way BFS bounded by character or character+colour), Text Type (typing past the right edge wraps to the next row and the final row wraps to the first), Rectangular Marquee (drag, move, `Ctrl/Cmd+C`, `Ctrl/Cmd+V`, Delete), Line, Rect, Filled Rect, Ellipse, Filled Ellipse (Bresenham rasterization with ghost preview and one final change on pointer release), Eyedropper (including `Alt+Click`), Mirror X/Y, Nudge, Resize Canvas with start/center/end anchors, Cell Grid Lines, Coordinate Rulers, and Wrap in TUI Frame (Single, Double, Rounded, Heavy with optional Top Title and Bottom Label). Editor shortcuts only fire while the canvas has focus, never inside text inputs.
- **Glyph Stamps**: Blocks & Shade, Geometric & Stickers, Box & Lines, CLI Symbols. Picking a stamp switches straight to the Stamp tool.
- **Multi-layer document**: `GlyphDocument { cols, rows, layers, activeLayerId }`, each layer `{ id, name, visible, locked, grid, colorMap }`. Layers panel supports Add, Duplicate, Rename, Hide/Show, Lock/Unlock, Move Up/Down, Merge Down, Delete. Composition is bottom-to-top over the active background; locked or hidden layers reject edits. Per-cell foreground/background colours live in `colorMap` and survive copy, paste, and merge. Palette presets include Cyber Cyan (`#09090B` / `#00F5D4`) and Neon Rose (`#09090B` / `#FF2D87`).
- **Undo/Redo** snapshot history covers every document and colour mutation; one pointer drag or shape drag is one undo step (60-step limit). Regenerating glyphs from filters after manual edits shows a banner with explicit Apply / Keep edits choices instead of silently discarding work.
- **Exports**: Copy Text, Copy HTML/JSX, Copy ANSI (true-color `38;2;R;G;B` / `48;2;R;G;B` SGR with control-sequence sanitization and trailing reset), Copy as Code (Python `ART = [...]`, TypeScript/JavaScript, Bash `printf` with proper escaping), `.TXT`, `.SVG`, `.PNG`, Save to Obsidian, plus the live code preview. Every format composes all visible layers, per-cell colours, the active glyph mode, and the TUI frame. Plain text keeps characters and layout only; colours, layers, and editable structure require `.omnivision`, SVG, or PNG.
- **Workspace `.omnivision` v2** stores the PixelGlyph `segmentState` (settings, palette, editor options, document snapshot, history) alongside tray assets, recipes, and undo stacks. v1 files migrate safely to v2 with defaults. IndexedDB autosave restores the last session. Malformed files raise a clear error and leave the active workspace untouched.

## OmniVision v2

- **Provenance:** every asset carries a record (segment, operation, parameters, model/tool version, timestamp, input-output relations). The `Asset provenance` drawer in the top navbar lists tray assets with history, opens per-asset event timelines, can send results to other segments, and re-runs the recorded operation chain as a Recipe. Exports redact local paths and sensitive metadata by default; the user opts in with the explicit toggle.
- **Comparison Lab:** Tone & Frequency, Features & Seg ship a lab that runs several algorithms and parameter variations on the same asset, shows the variants side by side with parameters, processing time, and metrics (mean delta, PSNR, SSIM where applicable), and sends the selected result to the Asset Tray or saves it as a Recipe.
- **Animated Glyph Timeline (PixelGlyph):** frame strip with add current frame, duplicate, delete, reorder, per-frame duration (apply to all), preview that matches export, GIF export (pure TypeScript encoder with frame delays), WebM export, and ANSI frame-sequence export with explicit timing headers. Layers and colours are preserved per frame; the timeline persists in the `.omnivision` segment state.
- **OCR Review Queue (DocScan & OCR, PDF Suite):** Tesseract.js scan flags OCR lines below a confidence threshold, shows the source snippet crop, lets the user correct text, approve or reject, then exports JSON / corrected text and indexes approved documents into the local RAG with page-level source links.
- **Frame Annotation Timeline (Motion & 3D):** per-frame tracking result with manual box correction, identity relabel, propagation of corrections to later frames, workspace persistence, and export of the annotation project as JSON / CSV.
- **Local Model & Dependency Manager (Tool Hub):** `/api/tools/catalog` probes 14 tools and models with version, measured file size, runtime requirement, source, license where known, and honest status (`installed`, `installable`, `manual`, `missing`). Python packages on the allowlist install through an explicit confirmation dialog with an async job, stage progress, log tail, timeout, and failure handling. Model checkpoints stay manual; nothing is downloaded silently.
- **Golden project tests:** `tests/golden.test.ts` runs a synthetic mainline project per segment with deterministic fixtures and asserts structure, dimensions, metadata, and tolerance checks; it does not depend on the user's private media or database.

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
  routers/          vision, domain, pdf, privacy, obsidian, automation, rag, scripts, tool_manager, tools_hub, health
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

Checks: `bun run typecheck`, `bun run lint`, `bun run build`, `bun test`, `python -m compileall -q backend`, and with the backend live on port 23005 `python backend/test_smoke.py`.

## Honest limitations

- **PDF/A:** Ghostscript is preferred when installed. Without it, `/api/pdf/to-pdfa` returns a PDF/A-1b XMP metadata fallback that has not been validated with a full PDF/A conformance validator; the PDF Suite UI states this next to the button.
- **Optional OCR / model engines:** DocScan OCR runs in the browser with Tesseract.js (and the PDF OCR layer uses the Tesseract CLI). PaddleOCR, EasyOCR, TrOCR, and handwriting models are not bundled and are reported as unavailable rather than simulated.
- **Motion & 3D:** operations that need a trained model, video sequence, multi-view set, DICOM file, or depth data (for example RAFT, SORT/ByteTrack, SfM, NeRF, ArcFace, diffusion) return HTTP 409 with an explicit reason from `/api/domain/ops` and the workbench shows that message. Single-image operations that are implemented (NDVI/NDWI, Hounsfield windowing, optical flow against a shifted copy, stereoscopic disparity, metrology, steganography, codecs, vector quantization, quality metrics, and others) run on the Python backend.
- **Tool Hub:** the 12 tool probes report real status per machine; optional tools such as MATLAB, PyTorch, Ultralytics, detectron2, and ImageMagick show NOT INSTALLED with an install command when absent.
- **Model & Dependency Manager:** only Python packages marked `auto` in the catalog allowlist can be installed from the UI (`pip install` into the same interpreter, with explicit confirmation). Model checkpoints (for example RAFT) report `manual` with an honest "not present" status and no download button. Installing requires network access on the user's machine; failures surface as a failed job with the captured log tail.
- **OCR Review Queue:** thresholds and line boxes come from Tesseract.js only; accuracy depends on image quality. Approved corrections are exported and indexed locally; nothing is uploaded.
- **Frame Annotation Timeline:** tracking is a blob-based single-image detector, not a trained SORT/ByteTrack model. It tracks what is visible in the frame; multi-frame video tracking needs the optional models that are not bundled.
- **Backend CORS:** only loopback origins (`127.0.0.1` / `localhost` on any port) are allowed so parallel local preview ports work without opening the API to other hosts.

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
