"use client"

import * as React from "react"
import { BookmarkPlus, Camera, Clipboard, Download, FileSpreadsheet, PanelRightClose, PanelRightOpen, ScanText, Sparkles, Trash2 } from "lucide-react"
import { VisionWorkbench } from "@/modules/shared-core/components/vision-workbench"
import { OcrReviewPanel, type OcrReviewSource } from "@/modules/shared-core/components/ocr-review-panel"
import { pendingReviewCount } from "@/modules/shared-core/lib/ocr-review"
import { DOCSCAN_OPS } from "@/modules/seg-04-docscan-ocr/lib/ops"
import { Button } from "@/modules/shared-core/components/ui/button"
import { Input } from "@/modules/shared-core/components/ui/input"
import { blobToImageData, downloadBlob } from "@/modules/shared-core/lib/image-io"
import { computePost } from "@/modules/shared-core/lib/compute-bridge"
import { addAsset, getAsset, showToast, useStudio } from "@/modules/shared-core/state/studio-store"
import { openObsidianUri, saveAssetToObsidian } from "@/modules/shared-core/lib/obsidian-bridge"
import { SegmentBadge } from "@/modules/shared-core/components/segment-icon"

interface CellRect {
  x: number
  y: number
  w: number
  h: number
}

export function DocScanPanel() {
  const [rightPanel, setRightPanel] = React.useState<"snip" | "review" | null>("snip")
  const activeId = useStudio((s) => s.activeAssetId)
  const tray = useStudio((s) => s.tray)
  const ocrQueue = useStudio((s) => s.ocrQueue)
  const [saving, setSaving] = React.useState(false)
  const pendingOcr = pendingReviewCount(ocrQueue)
  const activeAsset = tray.find((item) => item.id === activeId) ?? null
  const reviewSource: OcrReviewSource | null =
    activeAsset && activeAsset.kind === "image"
      ? { kind: "image", assetId: activeAsset.id, assetName: activeAsset.name, blob: activeAsset.blob }
      : null

  const saveToObsidian = async () => {
    const asset = getAsset(activeId)
    if (!asset) {
      showToast("Select a tray asset to save to the Obsidian vault.")
      return
    }
    setSaving(true)
    try {
      const note = await saveAssetToObsidian(asset)
      if (!note.ok) {
        showToast(note.error)
        return
      }
      showToast(`Saved to vault: ${note.result.note_path}`)
      openObsidianUri(note.result.uri)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-border bg-card px-3">
        <SegmentBadge segment="seg-04-docscan-ocr" />
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold tracking-tight">DocScan &amp; OCR</div>
          <div className="truncate text-[10px] text-muted-foreground">Dewarp, Sauvola, Snip-to-Spreadsheet, Tesseract OCR, barcode</div>
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!activeId || saving}
          onClick={() => void saveToObsidian()}
          className="ml-auto h-7 shrink-0 gap-1.5 text-[11px]"
          title="Save active scan as Markdown note plus attachment in the Obsidian vault"
        >
          <BookmarkPlus className="size-3.5" />
          {saving ? "Saving..." : "Save to Obsidian"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant={rightPanel === "review" ? "default" : "outline"}
          onClick={() => setRightPanel((panel) => (panel === "review" ? null : "review"))}
          className="h-7 shrink-0 gap-1.5 text-[11px]"
          aria-pressed={rightPanel === "review"}
          data-testid="docscan-review-toggle"
          title="Shared OCR review queue: flag low-confidence lines, correct text, approve, export and index in RAG"
        >
          <ScanText className="size-3.5" />
          {pendingOcr ? `Review Queue (${pendingOcr})` : "Review Queue"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant={rightPanel === "snip" ? "default" : "outline"}
          onClick={() => setRightPanel((panel) => (panel === "snip" ? null : "snip"))}
          className="h-7 shrink-0 gap-1.5 text-[11px]"
          aria-expanded={rightPanel === "snip"}
          data-testid="docscan-snip-toggle"
        >
          {rightPanel === "snip" ? <PanelRightClose className="size-3.5" /> : <PanelRightOpen className="size-3.5" />}
          {rightPanel === "snip" ? "Hide Snip" : "Snip to Spreadsheet"}
        </Button>
      </div>
      <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
        <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
          <VisionWorkbench
            segment="seg-04-docscan-ocr"
            title="Document cleanup"
            subtitle="Geometry, binarization, quality, layout"
            ops={DOCSCAN_OPS}
          />
        </div>
        {rightPanel === "snip" ? (
          <div className="flex min-h-0 w-[340px] shrink-0 flex-col overflow-hidden border-l border-border">
            <SnipSpreadsheet />
          </div>
        ) : null}
        {rightPanel === "review" ? (
          <div className="flex min-h-0 w-[380px] shrink-0 flex-col overflow-hidden border-l border-border">
            <OcrReviewPanel source={reviewSource} />
          </div>
        ) : null}
      </div>
    </div>
  )
}

function SnipSpreadsheet() {
  const activeId = useStudio((s) => s.activeAssetId)
  const [img, setImg] = React.useState<{ width: number; height: number; data: Uint8ClampedArray } | null>(null)
  const [canvasSize, setCanvasSize] = React.useState({ w: 0, h: 0 })
  const [rect, setRect] = React.useState<CellRect | null>(null)
  const [dragStart, setDragStart] = React.useState<{ x: number; y: number } | null>(null)
  const [busy, setBusy] = React.useState<string | null>(null)
  const [rows, setRows] = React.useState<string[][]>([])
  const [ocrText, setOcrText] = React.useState("")
  const [barcode, setBarcode] = React.useState<string | null>(null)
  const imgRef = React.useRef<HTMLCanvasElement | null>(null)

  React.useEffect(() => {
    const asset = getAsset(activeId)
    if (!asset) return
    blobToImageData(asset.blob)
      .then((imgData) => {
        setImg({ width: imgData.width, height: imgData.height, data: new Uint8ClampedArray(imgData.data) })
        setRect(null)
        setRows([])
        setOcrText("")
        setBarcode(null)
      })
      .catch(() => undefined)
  }, [activeId])

  React.useEffect(() => {
    const canvas = imgRef.current
    if (!canvas || !img) return
    canvas.width = img.width
    canvas.height = img.height
    const ctx = canvas.getContext("2d")
    if (!ctx) return
    ctx.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0)
  }, [img])

  React.useEffect(() => {
    const el = imgRef.current
    if (!el) return
    const observer = new ResizeObserver(() => {
      setCanvasSize({ w: el.clientWidth, h: el.clientHeight })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [img])

  const pointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const el = imgRef.current
    if (!el) return { x: 0, y: 0 }
    const r = el.getBoundingClientRect()
    return { x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) }
  }

  const cropRegion = (region: CellRect): HTMLCanvasElement | null => {
    const src = imgRef.current
    if (!src || !img) return null
    const sx = Math.round(region.x * img.width)
    const sy = Math.round(region.y * img.height)
    const sw = Math.max(1, Math.round(region.w * img.width))
    const sh = Math.max(1, Math.round(region.h * img.height))
    const out = document.createElement("canvas")
    out.width = sw * 2
    out.height = sh * 2
    const ctx = out.getContext("2d")
    if (!ctx) return null
    ctx.imageSmoothingEnabled = true
    ctx.drawImage(src, sx, sy, sw, sh, 0, 0, out.width, out.height)
    return out
  }

  const runOcr = async (target: "snip" | "full") => {
    if (!img) return
    setBusy("Loading Tesseract...")
    try {
      const Tesseract = (await import("tesseract.js")).default
      const canvas = target === "snip" && rect ? cropRegion(rect) : imgRef.current
      if (!canvas) return
      setBusy("Recognizing text...")
      const result = await Tesseract.recognize(canvas, "eng")
      const text = result.data.text.trim()
      setOcrText(text)
      const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0)
      const table = lines.map((line) => line.split(/\s{2,}|\t|\s*\|\s*/).map((c) => c.trim()).filter(Boolean))
      const width = Math.max(1, ...table.map((r) => r.length))
      setRows(table.map((r) => [...r, ...new Array(width - r.length).fill("")]))
      setBusy(null)
    } catch (error) {
      setBusy(null)
      showToast(error instanceof Error ? error.message : "OCR failed")
    }
  }

  const detectBarcode = async () => {
    const src = imgRef.current
    if (!src) return
    type BD = new (opts?: { formats?: string[] }) => { detect: (source: CanvasImageSource) => Promise<Array<{ rawValue: string; format: string }>> }
    const Ctor = (window as unknown as { BarcodeDetector?: BD }).BarcodeDetector
    if (!Ctor) {
      showToast("BarcodeDetector is unavailable in this browser; the Python pyzbar path is required.")
      return
    }
    try {
      const detector = new Ctor({ formats: ["qr_code", "code_128", "ean_13", "code_39"] })
      const found = await detector.detect(src)
      setBarcode(found.length ? found.map((f) => `${f.format}: ${f.rawValue}`).join("\n") : "No barcode found")
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Barcode detection failed")
    }
  }

  const tsv = React.useMemo(() => rows.map((r) => r.join("\t")).join("\n"), [rows])
  const csv = React.useMemo(() => rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(",")).join("\r\n"), [rows])

  const exportXlsx = async () => {
    const res = await computePost<{ xlsx_b64?: string; detail?: string }>("/api/table/xlsx", { rows })
    if (!res.ok) {
      showToast(`Local engine unavailable (${res.error}); CSV export still works.`)
      return
    }
    const data = res.data
    if (!data.xlsx_b64) {
      showToast("Engine returned no workbook.")
      return
    }
    const binary = atob(data.xlsx_b64)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    downloadBlob(new Blob([bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), "snip-table.xlsx")
  }

  const sendToDoc = () => {
    if (!ocrText.trim()) return
    addAsset({
      name: `ocr-${Date.now()}.txt`,
      kind: "text",
      mime: "text/plain",
      blob: new Blob([ocrText], { type: "text/plain" }),
      text: ocrText,
      source: "seg-04-docscan-ocr",
    })
    showToast("OCR text added to the Universal Asset Tray.")
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-card">
      <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-border bg-card px-3 py-2">
        <span className="min-w-0 truncate text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Snip-to-Spreadsheet</span>
        <span className="hidden text-[10px] text-muted-foreground sm:inline" title="Optional handwriting and recognition models are listed as unavailable in Tool Hub until installed">
          OCR engine: Tesseract.js (PaddleOCR / EasyOCR / TrOCR and handwriting models are not bundled)
        </span>
        <div className="ml-auto flex flex-wrap gap-1.5">
          <Button type="button" size="sm" variant="outline" className="h-7 gap-1 text-[11px]" disabled={!img || !!busy} onClick={() => void runOcr("snip")}>
            <ScanText className="size-3.5" />
            OCR snip
          </Button>
          <Button type="button" size="sm" variant="outline" className="h-7 gap-1 text-[11px]" disabled={!img || !!busy} onClick={() => void runOcr("full")}>
            <Sparkles className="size-3.5" />
            OCR page
          </Button>
          <Button type="button" size="sm" variant="outline" className="h-7 gap-1 text-[11px]" disabled={!img} onClick={() => void detectBarcode()}>
            <Camera className="size-3.5" />
            Barcode
          </Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {!img ? (
          <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
            Load an image, PDF page render, or tray asset to start.
          </div>
        ) : (
          <div className="space-y-3">
            <div className="relative min-w-0 select-none overflow-hidden rounded-xl border border-border bg-muted/30">
              <canvas
                ref={imgRef}
                className="block max-h-[320px] w-full cursor-crosshair touch-none object-contain"
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId)
                  const p = pointer(e)
                  setDragStart(p)
                  setRect({ x: p.x, y: p.y, w: 0, h: 0 })
                }}
                onPointerMove={(e) => {
                  if (!dragStart) return
                  const p = pointer(e)
                  setRect({
                    x: Math.min(dragStart.x, p.x),
                    y: Math.min(dragStart.y, p.y),
                    w: Math.abs(p.x - dragStart.x),
                    h: Math.abs(p.y - dragStart.y),
                  })
                }}
                onPointerUp={() => setDragStart(null)}
              />
              {rect && rect.w > 0.01 && rect.h > 0.01 ? (
                <div
                  className="pointer-events-none absolute border-2 border-primary bg-primary/15"
                  style={{ left: `${rect.x * 100}%`, top: `${rect.y * 100}%`, width: `${rect.w * 100}%`, height: `${rect.h * 100}%` }}
                />
              ) : null}
            </div>
            <div className="text-[10px] text-muted-foreground">
              Drag a table region, then run OCR snip. {canvasSize.w ? `Viewport ${canvasSize.w}x${canvasSize.h}.` : ""}
            </div>

            {busy ? <div className="rounded-md border border-border bg-muted/30 px-2 py-1.5 text-[11px] text-muted-foreground">{busy}</div> : null}
            {barcode ? <pre className="rounded-md border border-border bg-background p-2 text-[11px]">{barcode}</pre> : null}

            {rows.length ? (
              <div className="space-y-2">
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <Button type="button" size="sm" variant="outline" className="h-7 gap-1 text-[11px]" onClick={() => { void navigator.clipboard.writeText(tsv); showToast("TSV copied. Paste into Excel or Sheets.") }}>
                    <Clipboard className="size-3.5" />
                    Copy TSV
                  </Button>
                  <Button type="button" size="sm" variant="outline" className="h-7 gap-1 text-[11px]" onClick={() => downloadBlob(new Blob([csv], { type: "text/csv" }), "snip-table.csv")}>
                    <Download className="size-3.5" />
                    CSV
                  </Button>
                  <Button type="button" size="sm" variant="outline" className="h-7 gap-1 text-[11px]" onClick={() => void exportXlsx()}>
                    <FileSpreadsheet className="size-3.5" />
                    XLSX
                  </Button>
                  <Button type="button" size="sm" variant="outline" className="h-7 gap-1 text-[11px]" onClick={sendToDoc}>
                    <Sparkles className="size-3.5" />
                    Send to Tray
                  </Button>
                  <Button type="button" size="icon-sm" variant="ghost" onClick={() => { setRows([]); setOcrText("") }} aria-label="Clear table">
                    <Trash2 className="size-4" />
                  </Button>
                </div>
                <div className="overflow-auto rounded-lg border border-border">
                  <table className="w-full border-collapse text-[11px]">
                    <tbody>
                      {rows.map((row, ri) => (
                        <tr key={ri}>
                          {row.map((cell, ci) => (
                            <td key={ci} className="border border-border p-0">
                              <Input
                                value={cell}
                                onChange={(e) => {
                                  const next = rows.map((r) => r.slice())
                                  next[ri][ci] = e.target.value
                                  setRows(next)
                                }}
                                className="h-7 rounded-none border-0 bg-transparent px-1.5 text-[11px]"
                              />
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="flex gap-1.5">
                  <Button type="button" size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => setRows((prev) => [...prev, new Array(prev[0]?.length ?? 1).fill("")])}>Add row</Button>
                  <Button type="button" size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => setRows((prev) => prev.map((r) => [...r, ""]))}>Add column</Button>
                </div>
              </div>
            ) : null}

            {ocrText && !rows.length ? (
              <pre className="max-h-56 overflow-auto rounded-lg border border-border bg-background p-2 text-[11px] whitespace-pre-wrap">{ocrText}</pre>
            ) : null}
          </div>
        )}
      </div>
    </div>
  )
}
