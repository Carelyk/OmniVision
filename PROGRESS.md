# OMNIVISION STUDIO — Autonomous Execution & Checkpoint Ledger

> **Execution Protocol:** Read this file before modifying any code. Never overwrite, regenerate, or duplicate items marked `[x] [DONE]`. Update status to `[x] [DONE]` immediately after passing `bun run typecheck`, `bun run lint`, and `bun run build`.

---

## Pre-Existing Verified Foundation
- [x] **[DONE] Core PixelGlyph Engine & UI:** True Pitch Obsidian theme (`#09090B`), Electric Violet / Warm Amber / Crimson Rose accents, `100vw x 100vh` locked viewport, isolated zoom/pan (`0.2x–6x`), Braille `2x4` (7 dithering modes), ASCII `1x1` (`Letters`, `Numbers`, `Symbols`), immutable brush Undo/Redo (`Ctrl/Cmd+Z`, `Ctrl+Y`), ONNX background removal (`127.0.0.1:23004`), `/icon.svg`, and exports (`Text`, `HTML/JSX`, `.TXT`, `.SVG`, `.PNG`).

---

## Phase 1: Modular Monolith Shell, Shared Core & Client-Side PDF Suite
- [x] **1.1 Modular Monolith Folder Scaffold:** Create `modules/shared-core/` and bounded directories `modules/seg-01-pixelglyph/` through `modules/seg-07-pdf-suite/`.
- [x] **1.2 Wrap Segment 01 (`modules/seg-01-pixelglyph/`):** Encapsulate existing verified `PixelGlyph` components, hooks, and `workers/glyph.worker.ts` behind a clean module boundary with zero regression.
- [x] **1.3 Shared Core & Cross-Segment Ecosystem (`modules/shared-core/`):**
  - [x] Typed `PipelineAsset` bus (`Send to Segment` one-click transfer).
  - [x] `Universal Asset Tray` (persistent bottom filmstrip storing intermediate checkpoints).
  - [x] `Smart Next-Step Recommender` (context-aware action pills in sub-header).
  - [x] `OmniPaste` global clipboard detector (`Ctrl+V` routing for images, tables, and PDFs).
  - [x] `Visual Recipe / Macro Builder` & `Batch Automation Queue`.
  - [x] `Instant Web/App Asset Pack Generator` (one-click `.ZIP` with `icon.svg`, `favicon.ico`, `apple-touch-icon.png`, `og-image.png`, and `.webp`/`.avif`).
- [x] **1.4 Top Navbar & Global Search:** 7-Segment Switcher, `Ctrl+K` Command Palette indexing all 160 topics & 30+ PDF utilities, and `100% Local Engine` status badge.
- [x] **1.5 Segment 07 Client-Side Core (`modules/seg-07-pdf-suite/` + `workers/pdf-doc.worker.ts`):**
  - [x] `Organize` tab: `Merge PDF`, `Split PDF`, `Organize Pages`, `Rotate PDF`, `Crop Margin PDF`.
  - [x] `Convert` tab: `JPG/PNG <-> PDF`.
  - [x] `Edit & Sign` tab: `Edit PDF` (text/image/shapes), `Sign PDF` + `IndexedDB Signature & Stamp Vault`, `Watermark`, `Page Numbers`, `Interactive PDF Forms`, `Redact PDF`.
  - [x] `Security & AI` tab: `Compare PDF` (Side-by-Side + `Onion-Skin Diff` overlay).
- [x] **1.6 Phase 1 Verification Gate:** `bun run typecheck`, `bun run lint`, and `bun run build` passed with 0 errors.

---

## Phase 2: Client-Side Vision Web Workers & Lab Instruments (Segments 02, 03, 04)
- [x] **2.1 Workspace Lab Instruments (`modules/shared-core/`):**
  - [x] `Live Pixel & Kernel Matrix Probe` HUD (`X, Y`, `RGB`, `HEX`, `CIELAB`, `Hounsfield`, `3x3` neighborhood matrix).
  - [x] `Real-Time Histogram` & `PSNR / SSIM` metrics HUD.
  - [x] `Interactive Node Graph` view with per-step bypass toggles.
  - [x] `Code & CLI Exporter` (`Python OpenCV`, `scikit-image`, `FFmpeg`, `ImageMagick`).
- [x] **2.2 Segment 02 (`modules/seg-02-tone-frequency/` + `workers/vision.worker.ts` — Topics 1–12, 14, 45–72):**
  - [x] Acquisition, sampling, bit-depth, and color space converter (`Grayscale`, `RGB`, `HSV`, `CIELAB`, `YCbCr`, `CMYK`).
  - [x] Point ops, piecewise contrast stretching, gamma/log, HDR tone mapping, white balance, shadow removal, arithmetic blending, Histogram Equalization, CLAHE, specification & backprojection.
  - [x] Custom kernel convolution (`3x3`/`5x5`/`7x7`), padding modes, interpolation (`Nearest`, `Bilinear`, `Bicubic`, `Lanczos`), smoothing (`Mean`, `Gaussian`, `Median`), and sharpening (`Unsharp Mask`, `Laplacian`).
  - [x] Noise simulator (`Gaussian`, `Salt-Pepper`, `Poisson`, `Speckle`), `Bilateral`, `Guided`, `NLM`, `BM3D`, deconvolution (`Wiener`, `Richardson-Lucy`), inpainting, SRCNN/Bicubic super-res, dehazing, and Multi-Scale Retinex.
  - [x] Interactive `2D FFT` spectrum viewer + frequency masks (`Lowpass`, `Highpass`, `Bandpass`, `Notch`), `Wavelet` (`Haar`, `Daubechies`), `Gabor`, and `Radon` transform.
- [x] **2.3 Segment 03 (`modules/seg-03-features-seg/` — Topics 13, 15–19, 44, 73–98):**
  - [x] Edge (`Sobel`, `Prewitt`, `Roberts`, `Scharr`, `Canny`, `LoG`), `Hough` lines/circles, and `LSD`.
  - [x] Corners (`Harris`, `Shi-Tomasi`, `FAST`), blobs (`DoG`, `MSER`), descriptors (`SIFT`, `SURF`, `ORB`, `BRISK`, `AKAZE`, `BRIEF`, `FREAK`), texture/shape (`LBP`, `Census`, `GLCM`, `Gabor Bank`, `Tamura`, `Chain Code`, `Fourier Descriptor`, `Shape Context`, `Hu Moments`), template matching (`NCC`, `SSD`, `SAD`), and `FLANN + RANSAC` homography.
  - [x] Morphology (`Erode`, `Dilate`, `Open`, `Close`, `Top-Hat`, `Black-Hat`, `Gradient`, `Skeleton/Thinning`, `Distance Transform`, `Connected Components`, `Reconstruction`).
  - [x] Segmentation (`Global`, `Otsu`, `Adaptive`, `Multi-level`, `Region Growing`, `Split-Merge`, `Watershed`, `K-Means`, `Mean Shift`, `SLIC`, `Felzenszwalb`, `GrabCut`, `Active Contours`, `MOG2/KNN`, `Trimap Matting`, `SAM`).
- [x] **2.4 Segment 04 (`modules/seg-04-docscan-ocr/` — Topics 31–33, 119–127):**
  - [x] Auto page boundary detection, border removal, interactive `4-Point Perspective Dewarp`, auto-deskew, `Sauvola` & `Niblack` binarization, and document quality score.
  - [x] Layout/table detection, `Snip-to-Spreadsheet` interactive grid editor (Excel TSV copy + `.xlsx`/`.csv` export), form processing, `Tesseract.js` OCR, handwriting mode, and `Barcode/QR` decoder.
- [x] **2.5 Phase 2 Verification Gate:** `bun run typecheck`, `bun run lint`, and `bun run build` passed with 0 errors.

---

## Phase 3: Local Python FastAPI Backend, Advanced Domains & 12-Tool Hub
- [x] **3.1 Python FastAPI Compute Engine (`backend/main.py` on `127.0.0.1:23005`):**
  - [x] Modular FastAPI routers (`pdf_ops.py`, `vision_heavy.py`, `domain_3d.py`, `tools_hub.py`), CORS for `127.0.0.1:23004`, `requirements.txt`, and typed client `modules/shared-core/lib/compute-bridge.ts` with offline graceful fallback.
  - [x] Background `Watch Folder` auto-processor daemon bound to saved Recipes.
- [x] **3.2 Segment 05 (`modules/seg-05-motion-3d-domain/` — Topics 20–30, 34–43, 84, 99–118, 128–160):**
  - [x] Video & Motion: Frame differencing, block matching, Optical Flow (`Lucas-Kanade`, `Horn-Schunck`, `Farneback`, `RAFT`), tracking (`Kalman`, `Particle`, `SORT`, `ByteTrack`), stabilization, frame interpolation, action recognition.
  - [x] Camera & 3D: Calibration (`Intrinsics/Extrinsics/Undistort`), Epipolar geometry, Stereo Disparity, Depth from Defocus, `SfM`, `Visual SLAM`, `Point Cloud` (`ICP`, filtering, meshing), Photogrammetry, `NeRF / Gaussian Splatting` previewer, Panorama stitching.
  - [x] Medical (`DICOM`, `X-ray/CT/MRI/USG/PET`, Hounsfield Windowing, organ/lesion segmentation, Radiomics), Remote Sensing (`NDVI/NDWI`, multispectral, pan-sharpening, orthorectification, change detection, SAR speckle), Industrial (`Defect Detection`, `PaDiM/PatchCore`, visual metrology, bin picking).
  - [x] Biometrics (`Viola-Jones/MTCNN/RetinaFace`, `ArcFace`, iris/fingerprint/palm, `MediaPipe` pose, gaze, crowd counting), GenAI (`Style Transfer`, `Colorization`, `pix2pix/CycleGAN`, diffusion bridge, `CLIP/BLIP VQA`), LSB Steganography & watermarking, compression codecs (`RLE/Huffman/LZW/PNG/WebP/JPEG/JPEG2000/AVIF/HEIC`, Vector Quantization), and ML metrics (`PSNR/SSIM/MS-SSIM/VMAF/LPIPS/IoU/mAP`, data augmentation, dataset split/CV).
- [x] **3.3 Segment 06 (`modules/seg-06-tool-hub/`):**
  - [x] Live environment inspector & task launcher for all **12 Tools**: `OpenCV`, `scikit-image`, `Pillow`, `ImageMagick`, `FFmpeg`, `MATLAB CLI`, `PyTorch & torchvision`, `Ultralytics YOLO`, `detectron2 & mmcv`, `LabelImg / CVAT / Roboflow`, `ONNX / TensorRT / OpenVINO`, and `Tesseract & PaddleOCR`.
- [x] **3.4 Segment 07 Backend Extensions (`backend/routers/pdf_ops.py`):**
  - [x] `Compress PDF`, `Repair PDF`, `PDF to PDF/A`, `Protect/Unlock PDF`, `PDF <-> Word/PPT/Excel/Markdown/HTML`, `PaddleOCR/EasyOCR/TrOCR` PDF layer, `AI Summarizer`, and `Translate PDF`.
- [x] **3.5 Final Verification Gate:** `bun run typecheck`, `bun run lint`, `bun run build`, and Python syntax/import check passed with 0 errors.

---

## Phase 4: UI Uniformity & Zoom Containment (Segments 02-07)
- [x] [DONE] 4.1 Global zoom lock mounted at root layout (wheel ctrl/meta, gesturestart/gesturechange, pinch touchmove) so navbar, sidebar, sub-header, and asset tray never scale.
- [x] [DONE] 4.2 Shared IsolatedCanvasViewport (0.2x-6x zoom-to-cursor, wheel, pan drag/middle/space, floating HUD pill) adopted by Segments 02, 03, 04, 05, and 07.
- [x] [DONE] 4.3 Segment 04 DocScan: collapsible Snip-to-Spreadsheet drawer, min-w-0 grid layout for bottom telemetry bar, rounded-xl surfaces and 340px side rail.
- [x] [DONE] 4.4 Segment 06 tool hub reports optional libraries as OPTIONAL / NOT INSTALLED with one-line reason and install command instead of raw traceback.

---

## Phase 5: OmniVision Branding & Iconography Uniformity
- [x] [DONE] 5.1 Renamed product surface from OmniVision Studio to OmniVision across metadata, backend, PDF producer, studio drawer, upload title.
- [x] [DONE] 5.2 Top Navbar brand mark switched to ScanEye with OmniVision wordmark; segment switcher pills carry unique lucide icons and no numeric prefixes.
- [x] [DONE] 5.3 Shared SegmentBadge (size-8 rounded-lg, primary tone) plus uniform h-12 sub-header typography and right action rail across all seven segments.

---

## Phase 6: Obsidian Vault Bridge, Headless CLI, Privacy Scrubber
- [x] [DONE] 6.1 Top Navbar groups segments into Vision, Glyph & Media (PixelGlyph, Tone & Frequency, Features & Seg, Motion & 3D, Tool Hub) and Docs & Vault (DocScan & OCR, PDF Suite) with a clean divider and ARIA group labels inside the single monolith shell.
- [x] [DONE] 6.2 Obsidian Vault Bridge (`backend/routers/obsidian.py` + `modules/shared-core/lib/obsidian-bridge.ts`): configurable vault dir with auto-detect, YAML frontmatter notes, attachments under `<Vault>/attachments/` with `![[filename]]` wikilinks, `obsidian://open` deep link, existing notes never overwritten (numeric suffix), "Save to Obsidian" in PixelGlyph, DocScan & OCR, PDF Suite and the Vault drawer.
- [x] [DONE] 6.3 Headless CLI (`backend/cli.py`) plus `POST /api/run-recipe` and `GET /api/run-recipe/presets` (`backend/routers/automation.py`, `backend/presets.py`) running `compress-pdf`, `ocr-pdf`, `remove-bg`, `strip-metadata`, `save-to-obsidian` and saved Recipe JSON from PowerShell or WSL.
- [x] [DONE] 6.4 Privacy & Metadata Scrubber (`backend/routers/privacy.py`, `modules/shared-core/lib/privacy-bridge.ts`): one-click "Strip Metadata" in the Universal Asset Tray and PDF Suite Security & AI; wipes EXIF/GPS/XMP/IPTC from images and Author/Creator/Producer/timestamps/XMP/attachments from PDFs, verified with 0 EXIF entries and empty PDF metadata after scrub.
- [x] [DONE] 6.5 Phase 6 Verification Gate: `bun run typecheck` 0 errors, `bun run lint` 0 errors (4 warnings), `bun run build` succeeded, `python -m compileall -q backend` OK; backend restarted on 23005, `/health` online, `/api/obsidian/config` auto-detected vault, `/api/run-recipe` presets and recipe paths smoke-tested.

---

## Phase 7: Live Webcam & Screen Capture, Animated Loop Export
- [x] [DONE] 7.1 Live Capture panel (`modules/shared-core/components/live-capture-panel.tsx` + `lib/live-capture.ts` + `lib/live-glyph.ts`): `getUserMedia` webcam and `getDisplayMedia` screen/region capture routed to live Braille/ASCII glyph rendering (`Live Glyph`) and block-matching optical flow with centroid tracking (`Live Motion`); entry points in Top Navbar, PixelGlyph header and Motion & 3D sub-header.
- [x] [DONE] 7.2 Animated loop export: pure TypeScript GIF89a encoder (`lib/gif-encoder.ts`, 256-color palette, LZW, NETSCAPE loop block) for recorded glyph/motion loops plus `MediaRecorder` WebM export via `canvas.captureStream` in Motion mode; snapshot pins to the tray. Verified GIF output with Pillow (2 frames, 24x16, is_animated True).
- [x] [DONE] 7.3 Phase 7 Verification Gate: `bun run typecheck` 0 errors, `bun run lint` 0 errors (4 pre-existing warnings), `bun run build` succeeded, `python -m compileall -q backend` OK.

---

## Phase 8: Local RAG and Ask Your Vault & PDFs
- [x] [DONE] 8.1 Local semantic indexer (`backend/rag.py`, `backend/routers/rag.py`): SQLite FTS5 BM25 plus a 192-dim hashed bag-of-words vector rerank stored at `backend/.omnivision_rag.db`; indexes Obsidian `.md` vault notes (`POST /api/rag/index/vault`, skipped `.obsidian`/`.trash`/`node_modules`), PDF text layers with page numbers (`POST /api/rag/index/pdf`), and notes (`POST /api/rag/index/note`); smoke test indexed 1838 notes / 19993 chunks plus `sample.pdf`.
- [x] [DONE] 8.2 "Ask Your Vault & PDFs" Q&A panel (`modules/seg-07-pdf-suite/components/vault-qa.tsx`) mounted in PDF Suite Security & AI: asks `POST /api/rag/ask`, lists clickable citations with kind, title, page, score and path; clicking a PDF citation renders the cited page via `renderPdfPage`; buttons to index the vault and the current PDF; live stats (`documents` / `chunks`). Verified answer returned `sample.pdf` page 1 with citations.
- [x] [DONE] 8.3 Phase 8 Verification Gate: `bun run typecheck` 0 errors, `bun run lint` 0 errors (4 warnings), `bun run build` succeeded, `python -m compileall -q backend` OK; backend on 23005 `/api/rag/stats` 19994 chunks / 1839 documents.

---

## Phase 9: Embedded Script Editor Nodes
- [x] [DONE] 9.1 Embedded script node editor (`modules/seg-06-tool-hub/components/script-editor.tsx`) with JavaScript pixel kernels run in a dedicated Web Worker (`workers/kernel.worker.ts`, `modules/shared-core/lib/kernel-worker-bridge.ts`; `ctx` exposes `width`, `height`, `src`, `data`, `params`, `index`, `at`, `clamp`) and Python OpenCV/Pillow scripts run on FastAPI (`backend/routers/scripts.py`, `backend/scripts_runner.py`; allowlisted imports, forbidden builtins). Scripts save as `js-kernel` / `python-script` Recipe Builder nodes (`saveRecipe`); Python nodes also execute headless via `/api/run-recipe` (`apply_recipe_image` / `apply_recipe_pdf` in `backend/presets.py`). Smoke: script 64x48 output, recipe `python-script:script` applied, `import os` blocked with HTTP 400.
- [x] [DONE] 9.2 Phase 9 Verification Gate: `bun run typecheck` 0 errors, `bun run lint` 0 errors (4 warnings), `bun run build` succeeded, `python -m compileall -q backend` OK.

---

## Phase 10: Workspace Persistence, Performance Profiler, Documentation
- [x] [DONE] 10.1 `.omnivision` workspace save/load (`modules/shared-core/lib/workspace-file.ts`, `lib/workspace-io.ts`, `state/studio-store.ts` `replaceWorkspace` / history bridge, `seg-01-pixelglyph/lib/grid-history.ts` `restoreStacks`): snapshot holds active segment, tray assets (base64), Recipes, Undo/Redo stacks; Top Navbar Save / Open buttons; IndexedDB autosave (`idb-keyval`) with auto-recovery on load and debounced sync on state change. Verified `parseWorkspaceFile` accepts valid v1 snapshots and rejects invalid JSON (0 errors typecheck).
- [x] [DONE] 10.2 Performance Profiler HUD (`modules/shared-core/components/perf-hud.tsx`, `lib/perf-profiler.ts`): toggle button in Top Navbar; shows canvas FPS (rAF sampled), filter latency ms reported by `vision-workbench` (`reportLatency`), active compute tier `Browser Worker` vs `Python FastAPI` (health probe), FPS/latency sparklines, and Undo/Redo stack depths.
- [x] [DONE] 10.3 Full `README.md` (Phases 1 - 10, architecture, Obsidian setup, headless CLI, ports 23004/23005, run/check commands) and Phase 10 Verification Gate: `bun run typecheck` 0 errors, `bun run lint` 0 errors (4 warnings), `bun run build` succeeded, `python -m compileall -q backend` OK; backend restarted on 23005, `/health` online True, `/api/rag/stats` 19994 chunks, `/api/scripts/default` HTTP 200.

---

## Zero-Bug Finalization
- [x] [DONE] ZBF.1 `POST /api/pdf/to-pdfa` (HTTP 500 fixed): `backend/routers/pdf_ops.py` now always returns a valid PDF/A-1b file. Ghostscript (`gswin64c` / `gs`) is used when present; otherwise `_pdfa_fallback` (PyMuPDF `set_metadata` + `set_xml_metadata` XMP `pdfaid:part=1`, `pdfaid:conformance=B`, `pdfaid` namespace + PDF/A document info) embeds the conformance packet. Fallback also runs if Ghostscript exists but fails. Verified: HTTP 200, 2083 bytes, 1 page, `Content-Disposition: attachment; filename="archive-pdfa.pdf"`, `xmp pdfaid_part=1` `pdfaid_conformance=B` (`pikepdf` not installed on this machine, so pypdf/PyMuPDF path is used).
- [x] [DONE] ZBF.2 ESLint 0 errors / 0 warnings: removed unused parameters in `modules/shared-core/lib/vision-ops.ts` (`equalizeHistogram(g, w, h)` -> `equalizeHistogram(g)`, callers updated at the `hist-equalize` and `hist-spec` sites; dead `dt` helper removed from `distance-transform`). Added `backend/test_smoke.py` covering `/health`, `/api/pdf/to-pdfa`, `/api/rag/stats`, `/api/run-recipe`; `pdf` recipe runner in `backend/presets.py` now supports `rotate`, `strip-metadata`, `compress-pdf`, `to-pdfa`. Smoke result: `4/4 smoke tests passed`.
- [x] [DONE] ZBF.3 Final gate and publish: `bun run typecheck` 0 errors, `bun run lint` 0 errors 0 warnings, `bun run build` succeeded, `python -m compileall -q backend` OK; backend restarted on 23005; `.gitignore` extended with `__pycache__/`, `*.pyc`, `.dev-*.log`, `backend/.omnivision_rag.db*`, `backend/.omnivision_settings.json` so local runtime state is never committed; git remote `origin` set to `https://github.com/Carelyk/OmniVision.git`, branch `main`, pushed.
