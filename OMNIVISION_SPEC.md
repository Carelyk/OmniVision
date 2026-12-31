# OMNIVISION STUDIO — Modular Monolith Master Specification

## 0. Execution, Architecture & Markdown Rules (MANDATORY)
1. **Autonomous Continuous Execution:** Execute all phases sequentially from start to finish without pausing to ask for confirmation, clarification, or permission. Resolve all technical choices autonomously using the architecture defined below.
2. **Strict Non-Repetition & Checkpoint Ledger (`PROGRESS.md`):** Maintain `PROGRESS.md` at the project root. Before writing code for any module, read `PROGRESS.md`. Never rewrite, overwrite, or regenerate modules already marked `[DONE]` and verified.
3. **Strict Modular Monolith Boundaries:**
   - Keep everything inside this single repository (`Downloads\Project\PixelGlyph`), organized into isolated domain modules under `modules/seg-01-pixelglyph` through `modules/seg-07-pdf-suite`, sharing common state and types exclusively via `modules/shared-core/`.
   - **Zero Cross-Module Spaghetti:** Modules MUST NOT import internal components or private helpers directly from another segment module. All cross-segment data transfers (`Send to Segment`, `Universal Asset Tray`, `Recipe Macros`) must pass through the typed `PipelineAsset` bus in `modules/shared-core/`.
   - Keep `app/` routes thin—all UI panels, hooks, and business logic live inside their respective `modules/seg-XX-*` folder.
4. **Preserve Segment 01 (`PixelGlyph`):** Segment 01 (`Braille 2x4`, `ASCII 1x1 Letters/Numbers/Symbols`, 7 dithering modes, immutable Undo/Redo brush editor, color presets, exports) is already verified. Wrap and integrate it cleanly into `modules/seg-01-pixelglyph` without breaking any existing functionality.
5. **Zero Stubs / No Placeholders:** Every listed topic, tool, and PDF utility must have real working logic—either executed in a client-side Web Worker (`workers/`) or routed to the local Python FastAPI compute server (`backend/main.py` on `127.0.0.1:23005`) with clear offline status fallback when the Python daemon is stopped.
6. **Documentation & Markdown Standards:** Keep `OMNIVISION_SPEC.md` and `PROGRESS.md` formatted cleanly with ATX headings (`#`, `##`, `###`), bulleted checklists (`- [ ]` / `- [x]`), fenced code blocks with explicit language tags, and standard pipe tables.
7. **Verification Gate per Phase:** Run `bun run typecheck`, `bun run lint`, and `bun run build` after each phase (plus Python syntax check for `backend/`). Fix all errors immediately before advancing and updating `PROGRESS.md`.

---

## 1. Modular Monolith Directory Structure
```text
PixelGlyph/                         # Single Monolith Repository (Frontend: 127.0.0.1:23004)
├── app/                            # Next.js App Router (Thin Shell & Route Entry)
│   ├── layout.tsx                  # True Pitch Obsidian Theme + Global Providers
│   ├── page.tsx                    # Main 100vw x 100vh Studio Workspace Entry
│   └── api/                        # Next.js Internal BFF / Proxy to Local Python Compute
├── modules/                        # STRICT BOUNDED MODULES
│   ├── shared-core/                # Cross-segment contracts (Asset Tray, Pipeline Bus, Recipe Engine, Pixel Probe, HUD)
│   ├── seg-01-pixelglyph/          # [DONE] Segment 01 (Braille 2x4, ASCII 1x1, Brush History, Exports)
│   ├── seg-02-tone-frequency/      # Segment 02 (Color Spaces, Spatial/FFT Filters, Restoration)
│   ├── seg-03-features-seg/        # Segment 03 (Edges, Corners, Keypoints, Morphology, GrabCut/SAM)
│   ├── seg-04-docscan-ocr/         # Segment 04 (Dewarp, Sauvola, Snip-to-Spreadsheet, OCR, Barcode)
│   ├── seg-05-motion-3d-domain/    # Segment 05 (Video Flow/Tracking, Stereo/PointCloud, DICOM, NDVI, GenAI)
│   ├── seg-06-tool-hub/            # Segment 06 (12-Tool Environment Inspector & Watch Folder UI)
│   └── seg-07-pdf-suite/           # Segment 07 (30+ PDF Utilities, Signature Vault, Onion-Skin Diff)
├── workers/                        # Client-Side Web Workers (Isolated by compute domain)
│   ├── glyph.worker.ts             # PixelGlyph worker (existing)
│   ├── vision.worker.ts            # Convolution, 2D FFT, Canny/Harris, morphology, SLIC, Sauvola
│   └── pdf-doc.worker.ts           # PDF page manipulation & local OCR worker
├── backend/                        # Embedded Local Python Compute Engine (FastAPI on 127.0.0.1:23005)
│   ├── main.py                     # FastAPI Entrypoint + CORS (23004) + Watch Folder Daemon
│   ├── routers/                    # Modular Python Routers (pdf_ops, vision_heavy, domain_3d, tools_hub)
│   └── requirements.txt            # Local Python dependencies
├── OMNIVISION_SPEC.md              # Single Source of Truth
└── PROGRESS.md                     # Checkpoint Ledger
```

---

## 2. Visual Identity, Viewport & Navigation Architecture
Theme: True Pitch Obsidian (#09090B main background, #111114 sidebar/card surfaces, #18181B muted controls, 1px border-border, zero default green accents). Selectable accent tokens: Electric Violet (#8B5CF6), Warm Amber (#F59E0B), and Crimson Rose (#F43F5E).
Language: 100% English UI across all labels, tooltips, modals, and status messages.
Viewport Lock: 100vw x 100vh (overflow-hidden). Disable global browser zoom (ctrl + wheel outside canvas).
Isolated Interactive Workspace: Right-hand canvas is the sole zoomable (0.2x–6x zoom-to-cursor) and pannable (Space+Drag, middle-click, or View tool) viewport, featuring:
- Before/After Split-Screen Slider & Onion-Skin Transparency Overlay.
- Live Pixel & Kernel Matrix Probe HUD (cursor X, Y, RGB, HEX, CIELAB, Hounsfield, and 3x3 neighborhood matrix).
- Real-Time RGB/Luminance Histogram & Quality Metrics (PSNR, SSIM).
Dual-Level Navigation:
- Top Navbar: Switcher for all 7 Segments, Global Command Palette (Ctrl+K) indexing all 160 topics & 30+ PDF tools, and 100% Local Engine status badge (Browser Worker / Python FastAPI).
- Sub-Header & Dynamic Left Sidebar (340px): Tabbed controls tailored to the active segment + cross-segment action buttons (Send to Segment, Pin to Tray, Save Recipe, Export Code).

## 3. 14 Cross-Segment Ecosystem & Daily Laptop Utilities
1. Cross-Segment Magic Pipeline (Send to Segment): One-click transfer of active image/document output directly into any other segment without downloading/re-uploading.
2. Universal Asset Tray (Bottom Filmstrip): Persistent horizontal tray below the canvas holding thumbnails of intermediate checkpoints (Raw, No-BG, Dewarped, Glyph, Merged PDF) accessible across all segments.
3. Smart Next-Step Recommender: Context-aware action pills in the sub-header suggesting the logical next operation based on the latest output.
4. OmniPaste & Global Dropzone (Ctrl+V): Global clipboard listener detecting pasted screenshots, images, text tables, or files and routing them to the optimal segment.
5. Visual Recipe / Macro Builder: Record multi-step parameter chains across segments into reusable JSON presets.
6. Batch Automation Queue: Apply any saved Recipe to multiple dropped images or PDFs simultaneously with progress tracking and ZIP export.
7. Interactive Node Graph & Bypass: Visual node diagram of the active processing pipeline with per-node enable/disable bypass toggles.
8. Live Pixel & Kernel Matrix Probe: Real-time hover inspector showing coordinates, color spaces, and 3x3 pixel values.
9. Code & CLI Exporter: Generate reproducible Python (OpenCV / scikit-image) or CLI (FFmpeg / ImageMagick) scripts matching exact slider parameters.
10. Watch Folder Auto-Processor (Backend): Monitor a user-specified local directory and automatically execute a bound Recipe on newly added files.
11. Snip-to-Spreadsheet (Segment 04): Drag-select any table region in an image or PDF to detect cells, run OCR, edit in a mini-grid, copy TSV for Excel (Ctrl+V), or export .xlsx/.csv.
12. Interactive Document Diff & Pixel Loupe (Segment 07 & Workspace): Side-by-side and Onion-Skin comparison highlighting changed text/pixels with offset alignment.
13. Signature & Stamp Vault (Segment 07): Store transparent digital signatures and stamps locally in IndexedDB for instant placement onto PDFs.
14. Instant Web/App Asset Pack Generator: One-click .ZIP export generating icon.svg, favicon.ico, apple-touch-icon.png, og-image.png (1200x630), and optimized .webp/.avif variants.

## 4. Complete 7-Segment Specification (160 Topics + 12 Tools + 30+ PDF Utilities)

### Segment 01: 01 · PixelGlyph (Creative Glyph & Retro Studio)
Preserve existing verified engine (Braille 2x4 with 7 dithering algorithms, ASCII 1x1 Letters/Numbers/Symbols with calibrated density ramps & background cutoff, immutable stroke-based Undo/Redo brush editor, color palette presets, and Text / HTML-JSX / TXT / SVG / PNG exports).
Add K-Means Color Palette Quantizer and Print Halftone / Vector Stencil modes as optional extensions without altering default behavior.

### Segment 02: 02 · Tone & Frequency (Topics 1–12, 14, 45–72)
Acquisition, Sampling & Color Spaces (#1–4, #50, #55): Bit-depth/dynamic range simulator, spatial sampling/quantization, color space converter & channel inspector (Grayscale, RGB, HSV, CIELAB, YCbCr, CMYK).
Point Operations & Histogram (#5, #8, #9, #51–52, #68–72): Brightness, contrast, negative, piecewise contrast stretching, gamma & log transforms, HDR tone mapping, white balance / color constancy, shadow removal, image arithmetic/blending (Add, Subtract, Multiply, Screen, Difference, XOR), Histogram Equalization, CLAHE, Histogram Specification, and Histogram Backprojection.
Spatial Filtering & Interpolation (#6, #10–11, #45–48): Convolution vs. correlation toggle, custom kernel matrix editor (3x3, 5x5, 7x7), boundary padding (Zero, Reflect, Replicate, Wrap), resampling (Nearest, Bilinear, Bicubic, Lanczos), smoothing (Mean, Gaussian, Median), and sharpening (Unsharp Masking, Laplacian).
Noise, Restoration & Advanced Filters (#12, #53, #61–67): Noise generator (Gaussian, Salt-and-Pepper, Poisson, Speckle), edge-preserving filters (Bilateral, Guided Filter, Non-Local Means, BM3D), deconvolution (Wiener, Richardson-Lucy), inpainting (Diffusion, Exemplar/PatchMatch), super-resolution (Bicubic + ONNX SRCNN), dehazing/defogging (Dark Channel Prior), and Multi-Scale Retinex.
Frequency & Integral Transforms (#7, #14, #56–60): Interactive 2D FFT magnitude/phase spectrum viewer with frequency-domain masks (Ideal/Gaussian/Butterworth Lowpass, Highpass, Bandpass, Notch Filter), Wavelet decomposition (Haar, Daubechies), Gabor filter bank, and Radon transform (sinogram & inverse).

### Segment 03: 03 · Features & Segmentation (Topics 13, 15–19, 44, 73–98)
Edge & Line Detection (#13, #27, #73, #81): Sobel, Prewitt, Roberts, Scharr, Canny (hysteresis thresholds), LoG (Laplacian of Gaussian) & zero-crossing, Hough Transform (lines & circles), and Line Segment Detector (LSD).
Keypoints, Corners, Blobs & Descriptors (#16, #74–80, #82–83): Corners (Harris, Shi-Tomasi, FAST), Blobs (DoG, MSER), Keypoint descriptors (SIFT, SURF, ORB, BRISK, AKAZE, BRIEF, FREAK), Texture & Shape descriptors (LBP, Census Transform, GLCM, Gabor Bank, Tamura, Chain Code, Fourier Descriptor, Shape Context, Contours & Hu Moments), Template Matching (NCC, SSD, SAD), and Feature Matching (FLANN + RANSAC Homography visualizer).
Morphology (#15, #94–98): Structuring element builder (Rect, Ellipse, Cross), Erosion, Dilation, Opening, Closing, Top-Hat, Black-Hat, Morphological Gradient, Skeletonization / Thinning, Distance Transform, Connected Components & regionprops, and Morphological Reconstruction.
Segmentation & Matting (#17–19, #44, #85–93): Global, Otsu, Adaptive, and Multi-level Thresholding, Region Growing, Split-and-Merge, Marker-Based Watershed, K-Means & Mean Shift clustering, SLIC & Felzenszwalb superpixels, Graph Cut / GrabCut / Normalized Cut, Active Contours (Snakes / Level Set), MOG2 / KNN background subtraction, Trimap Matting, and SAM (Segment Anything ONNX/Python).

### Segment 04: 04 · DocScan & OCR (Topics 31–33, 119–127)
Document Geometry & Cleanup (#31–32, #119–121, #127): Automatic page boundary detection, border removal, interactive 4-point projective dewarp (#49), auto-deskew, document binarization (Sauvola, Niblack, Adaptive), and Document Quality Assessment score.
Structure, Forms & Recognition (#33, #122–126): Layout & table structure detection (feeding Snip-to-Spreadsheet), form field processing, multi-engine OCR (Tesseract.js in-browser + PaddleOCR, EasyOCR, TrOCR via backend), handwriting recognition mode, and Barcode/QR code scanner (ZXing / pyzbar).

### Segment 05: 05 · Motion, 3D & Specialized Domains (Topics 20–30, 34–43, 84, 99–118, 128–160)
Video & Motion Analysis (#28–30, #84, #103–108): Frame differencing, block matching & motion compensation, dense/sparse Optical Flow (Lucas-Kanade, Horn-Schunck, Farneback, RAFT), multi-object tracking (Kalman Filter, Particle Filter, SORT, ByteTrack), video stabilization, frame interpolation, and action recognition.
Camera Geometry & 3D Vision (#23–26, #109–118): Camera calibration (Intrinsics, Extrinsics, lens Undistort), Epipolar geometry (Fundamental & Essential matrix), stereo matching & disparity depth map, depth from defocus, Structure from Motion (SfM), Visual SLAM trajectory preview, Point Cloud viewer (ICP alignment, filtering, meshing), photogrammetry, NeRF / Gaussian Splatting previewer, and Panorama stitching (seam finding & multi-band blending).
Medical, Remote Sensing & Industrial (#34–36, #128–143):
Medical: DICOM loader, modality presets (X-ray, CT, MRI, USG, PET), Hounsfield Unit (HU) windowing (Width/Level), organ/lesion segmentation, and Radiomics feature extraction.
Remote Sensing: Multispectral/hyperspectral band math (NDVI, NDWI), pan-sharpening, orthorectification/georeferencing metadata, change detection, and SAR speckle filtering.
Industrial: Surface defect detection, anomaly detection (PaDiM, PatchCore), visual metrology (pixel-to-mm calibration & measurement), and bin-picking pose preview.
Biometrics, GenAI, Compression & Evaluation (#20–22, #37–43, #99–102, #144–160):
Biometrics: Face detection (Viola-Jones, MTCNN, RetinaFace), face recognition (ArcFace), iris/fingerprint/palm enhancement, MediaPipe pose estimation, gaze tracking, and crowd counting.
GenAI & Media: Style transfer, image colorization, pix2pix / CycleGAN image-to-image, diffusion/text-to-image bridge, CLIP / BLIP captioning & VQA, and LSB steganography & watermarking.
Compression & ML Metrics: Lossless (RLE, Huffman, LZW, PNG, WebP) & lossy (JPEG, JPEG2000, AVIF, HEIC) codec inspector, Vector Quantization, quality metrics (PSNR, SSIM, MS-SSIM, VMAF, LPIPS), data augmentation pipeline, detection metrics (IoU, mAP), and dataset train/val/test split & cross-validation helper.

### Segment 06: 06 · 12-Tool Hub & Watch Folder
Live local environment inspector & task launcher for all 12 tools:
OpenCV (cv2)
scikit-image (skimage)
Pillow (PIL)
ImageMagick (magick CLI)
FFmpeg (ffmpeg CLI)
MATLAB Image Processing Toolbox (matlab -batch CLI)
PyTorch & torchvision
Ultralytics (YOLO)
detectron2 & mmcv
LabelImg / CVAT / Roboflow (annotation launcher & format converter)
ONNX / TensorRT / OpenVINO (model inspector & benchmark)
Tesseract & PaddleOCR
Includes the Watch Folder Auto-Processor UI to bind local directories to saved Recipes.

### Segment 07: 07 · PDF & Doc Suite (30+ Local PDF Utilities)
Organized into 4 sidebar tabs (Organize, Convert, Edit & Sign, Security & AI):
Tab 1 — Organize: Merge PDF (drag-and-drop reorder), Split PDF (by page/range), Organize Pages (delete/insert/reorder thumbnails), Rotate PDF, Crop Margin PDF (interactive canvas crop box), Compress PDF (low/medium/extreme), and Repair PDF.
Tab 2 — Convert: PDF to Word (.docx), PDF to PowerPoint (.pptx), PDF to Excel (.xlsx), PDF to JPG/PNG, PDF to Markdown (.md), PDF to PDF/A (ISO archive), Word to PDF, PowerPoint to PDF, Excel to PDF, JPG/PNG to PDF (margin & orientation), and HTML / URL to PDF.
Tab 3 — Edit & Sign: Edit PDF (text, images, vector shapes), Sign PDF (draw pad + Signature & Stamp Vault), Watermark (text/image, opacity, tiling, position), Page Numbers, Interactive PDF Forms (auto-detect & fill/create text, checkbox, radio, dropdown fields), and Redact PDF (permanent black-box content removal).
Tab 4 — Security & AI: Protect PDF (password encryption), Unlock PDF (remove password), OCR PDF (searchable text layer via Tesseract/PaddleOCR), Compare PDF (side-by-side + Onion Skin Diff), AI Summarizer, and Translate PDF (layout-preserving).

## 5. Phased Implementation Roadmap (PROGRESS.md Ledger)
Phase 1: Modular Monolith folder setup (modules/shared-core + modules/seg-01-*..seg-07-*), wrap existing PixelGlyph into modules/seg-01-pixelglyph as [DONE], build 7-Segment Top Navbar, Ctrl+K Command Palette, Universal Asset Tray, Cross-Segment Pipeline, Smart Next-Step, OmniPaste, Recipe/Macro Builder, Asset Pack ZIP Exporter, and client-side Segment 07 (PDF Suite) (pdf-lib, pdfjs-dist, Signature Vault, Onion-Skin Diff).
Phase 2: Build client-side Web Workers (workers/vision.worker.ts, workers/pdf-doc.worker.ts) and full UI for Segment 02 (Tone & Frequency), Segment 03 (Features & Segmentation), Segment 04 (DocScan, Snip-to-Spreadsheet & OCR), plus Live Pixel/Matrix Probe, Node Graph View, and Code/CLI Exporter.
Phase 3: Build embedded Python FastAPI Compute Backend (backend/main.py on 127.0.0.1:23005, backend/routers/*, requirements.txt), Watch Folder daemon, Segment 05 (Motion, 3D & Specialized Domains), Segment 06 (12-Tool Hub), and server-side Segment 07 conversions (Office <-> PDF, PDF/A, Repair, PaddleOCR, AI Summarize/Translate).

---

### 2. Teks Eksekusi untuk Coding Assistant Anda

Setelah menyimpan file **`OMNIVISION_SPEC.md`** di root proyek `C:\Users\User\Downloads\Project\PixelGlyph`, kirimkan perintah ini ke asisten koding Anda:

```text
Baca file `OMNIVISION_SPEC.md` di root proyek dan bangun **OmniVision Studio** mengikuti arsitektur **Modular Monolith** (`modules/shared-core` + `modules/seg-01-pixelglyph` sampai `modules/seg-07-pdf-suite` + `workers/` + `backend/` di port `23005`):

1. **Kerjakan Terus Tanpa Berhenti & Tanpa Bertanya:** Eksekusi seluruh pekerjaan dari **Phase 1 hingga Phase 3 selesai 100%** secara berurutan. Ambil semua keputusan teknis secara mandiri sesuai aturan di `OMNIVISION_SPEC.md` tanpa jeda konfirmasi.
2. **Jangan Ulangi Pekerjaan yang Sudah Selesai (`PROGRESS.md`):** Buat dan perbarui `PROGRESS.md` setiap kali satu modul selesai dan terverifikasi. Selalu baca `PROGRESS.md` terlebih dahulu dan jangan pernah menulis ulang modul yang sudah `[DONE]` (pertahankan kode Segmen 01 `PixelGlyph` yang sudah berjalan dengan membungkusnya ke `modules/seg-01-pixelglyph`).
3. **Verifikasi Wajib Tiap Fase:** Jalankan `bun run typecheck`, `bun run lint`, dan `bun run build` (serta cek sintaks Python untuk `backend/`) di akhir setiap fase sebelum lanjut ke fase berikutnya.
```
