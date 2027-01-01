"use client"

import * as React from "react"
import { Check, Database, Download, FileText, ScanText, Trash2, X } from "lucide-react"
import { Button } from "@/modules/shared-core/components/ui/button"
import { computePost } from "@/modules/shared-core/lib/compute-bridge"
import { blobToImageData, downloadBlob, imageDataToCanvas } from "@/modules/shared-core/lib/image-io"
import {
  buildReviewItems,
  mergeReviewItems,
  pendingReviewCount,
  removeReviewItem,
  reviewCorrectedText,
  reviewExport,
  reviewRagDocuments,
  setReviewItemStatus,
  updateReviewItemText,
  type OcrLineLike,
  type OcrReviewItem,
} from "@/modules/shared-core/lib/ocr-review"
import { setOcrQueue, showToast, useStudio } from "@/modules/shared-core/state/studio-store"
import { cn } from "@/modules/shared-core/lib/utils"

export type OcrReviewSource =
  | { kind: "image"; assetId: string | null; assetName: string; blob: Blob }
  | { kind: "pdf"; assetId: string | null; fileName: string; bytes: Uint8Array }

type FilterId = "all" | "pending" | "approved" | "rejected"

const MAX_PDF_PAGES_PER_SCAN = 10

interface OcrWorkerHandle {
  recognize: (
    image: HTMLCanvasElement,
    options?: Record<string, unknown>,
    output?: Record<string, boolean>,
  ) => Promise<{ data: { blocks?: unknown } }>
  terminate: () => Promise<unknown>
}

function collectLines(blocks: unknown): OcrLineLike[] {
  if (!Array.isArray(blocks)) return []
  const out: OcrLineLike[] = []
  for (const block of blocks) {
    const paragraphs = (block as { paragraphs?: unknown }).paragraphs
    if (!Array.isArray(paragraphs)) continue
    for (const paragraph of paragraphs) {
      const lines = (paragraph as { lines?: unknown }).lines
      if (!Array.isArray(lines)) continue
      for (const entry of lines) {
        const line = entry as {
          text?: unknown
          confidence?: unknown
          bbox?: { x0?: unknown; y0?: unknown; x1?: unknown; y1?: unknown }
        }
        if (typeof line.text !== "string") continue
        const bbox = line.bbox ?? {}
        if (
          typeof bbox.x0 !== "number" ||
          typeof bbox.y0 !== "number" ||
          typeof bbox.x1 !== "number" ||
          typeof bbox.y1 !== "number"
        ) {
          continue
        }
        out.push({
          text: line.text,
          confidence: typeof line.confidence === "number" ? line.confidence : 0,
          bbox: { x0: bbox.x0, y0: bbox.y0, x1: bbox.x1, y1: bbox.y1 },
        })
      }
    }
  }
  return out
}

/** Downscaled page image used for the source snippet preview; keeps the payload small. */
function snippetDataUrl(source: HTMLCanvasElement, maxSide = 1100): string {
  const scale = Math.min(1, maxSide / Math.max(source.width, source.height))
  const canvas = document.createElement("canvas")
  canvas.width = Math.max(1, Math.round(source.width * scale))
  canvas.height = Math.max(1, Math.round(source.height * scale))
  const ctx = canvas.getContext("2d")
  if (!ctx) return ""
  ctx.fillStyle = "#ffffff"
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL("image/jpeg", 0.72)
}

async function canvasFromDataUrl(dataUrl: string): Promise<HTMLCanvasElement> {
  const image = new Image()
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve()
    image.onerror = () => reject(new Error("Could not decode the rendered page image."))
    image.src = dataUrl
  })
  const canvas = document.createElement("canvas")
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("Canvas 2D context is unavailable.")
  ctx.drawImage(image, 0, 0)
  return canvas
}

function statusBadge(status: OcrReviewItem["status"]): string {
  if (status === "approved") return "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
  if (status === "rejected") return "border-destructive/40 bg-destructive/10 text-destructive"
  return "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400"
}

function SnippetPreview({ item }: { item: OcrReviewItem }) {
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null)
  const imageDataUrl = item.imageDataUrl
  const crop = item.crop

  React.useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext("2d")
    if (!ctx) return
    canvas.width = 360
    canvas.height = 64
    ctx.clearRect(0, 0, 360, 64)
    if (!imageDataUrl || !crop) return
    let alive = true
    const image = new Image()
    image.onload = () => {
      if (!alive) return
      const sx = crop.x * image.naturalWidth
      const sy = crop.y * image.naturalHeight
      const sw = Math.max(1, crop.w * image.naturalWidth)
      const sh = Math.max(1, crop.h * image.naturalHeight)
      const view = canvas.getContext("2d")
      if (!view) return
      view.fillStyle = "#ffffff"
      view.fillRect(0, 0, 360, 64)
      const scale = Math.min(360 / sw, 64 / sh)
      const dw = Math.max(1, sw * scale)
      const dh = Math.max(1, sh * scale)
      view.drawImage(image, sx, sy, sw, sh, (360 - dw) / 2, (64 - dh) / 2, dw, dh)
    }
    image.src = imageDataUrl
    return () => {
      alive = false
    }
  }, [imageDataUrl, crop])

  if (!imageDataUrl || !crop) {
    return (
      <div className="flex h-12 items-center justify-center rounded-md border border-dashed border-border text-[10px] text-muted-foreground">
        No source snippet stored for this item. Re-scan to capture page snippets.
      </div>
    )
  }
  return (
    <canvas
      ref={canvasRef}
      width={360}
      height={64}
      className="block h-16 w-full rounded-md border border-border bg-background"
      data-testid="ocr-snippet"
      aria-label="Source snippet for this OCR line"
    />
  )
}

interface OcrReviewPanelProps {
  source: OcrReviewSource | null
  className?: string
}

export function OcrReviewPanel({ source, className }: OcrReviewPanelProps) {
  const queue = useStudio((s) => s.ocrQueue)
  const [threshold, setThreshold] = React.useState(80)
  const [filter, setFilter] = React.useState<FilterId>("all")
  const [approvedOnly, setApprovedOnly] = React.useState(true)
  const [busy, setBusy] = React.useState<string | null>(null)
  const [ragBusy, setRagBusy] = React.useState(false)
  const [ragStatus, setRagStatus] = React.useState<string | null>(null)
  const [scanNote, setScanNote] = React.useState<string | null>(null)
  const [pdfPagesState, setPdfPagesState] = React.useState<{ bytes: Uint8Array; pages: number | null } | null>(null)

  const pdfBytes = source?.kind === "pdf" ? source.bytes : null
  const pdfPages = pdfBytes && pdfPagesState?.bytes === pdfBytes ? pdfPagesState.pages : null
  const setPdfPages = React.useCallback(
    (bytes: Uint8Array, pages: number | null) => setPdfPagesState({ bytes, pages }),
    [],
  )

  React.useEffect(() => {
    if (!pdfBytes) return
    let alive = true
    void (async () => {
      try {
        const { PDFDocument } = await import("pdf-lib")
        const doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true })
        if (alive) setPdfPagesState({ bytes: pdfBytes, pages: doc.getPageCount() })
      } catch {
        if (alive) setPdfPagesState({ bytes: pdfBytes, pages: null })
      }
    })()
    return () => {
      alive = false
    }
  }, [pdfBytes])

  const counts = React.useMemo(
    () => ({
      all: queue.length,
      pending: pendingReviewCount(queue),
      approved: queue.filter((item) => item.status === "approved").length,
      rejected: queue.filter((item) => item.status === "rejected").length,
    }),
    [queue],
  )

  const visible = React.useMemo(
    () => (filter === "all" ? queue : queue.filter((item) => item.status === filter)),
    [queue, filter],
  )

  const ready = React.useMemo(
    () => (approvedOnly ? queue.filter((item) => item.status === "approved") : queue.filter((item) => item.status !== "rejected")),
    [queue, approvedOnly],
  )

  const sourceLabel = source
    ? source.kind === "image"
      ? `${source.assetName} (single image)`
      : `${source.fileName}${pdfPages ? ` (${pdfPages} page${pdfPages === 1 ? "" : "s"})` : ""}`
    : null

  const runScan = async () => {
    if (!source) {
      showToast("Load an image (DocScan) or a PDF (PDF Suite) to scan for low-confidence OCR lines.")
      return
    }
    const thresholdValue = Math.max(0, Math.min(100, Number.isFinite(threshold) ? threshold : 80))
    setBusy("Loading Tesseract engine...")
    setScanNote(null)
    let worker: OcrWorkerHandle | null = null
    try {
      const Tesseract = (await import("tesseract.js")).default
      worker = (await Tesseract.createWorker("eng")) as unknown as OcrWorkerHandle
      const incoming: OcrReviewItem[] = []
      let flagged = 0
      let totalLines = 0
      let pages = 0
      if (source.kind === "image") {
        setBusy("Recognizing image...")
        const img = await blobToImageData(source.blob)
        const canvas = imageDataToCanvas({ width: img.width, height: img.height, data: img.data })
        const result = await worker.recognize(canvas, {}, { text: true, blocks: true })
        const lines = collectLines(result.data.blocks)
        totalLines = lines.length
        const items = buildReviewItems({
          lines,
          sourceAssetId: source.assetId,
          sourceName: source.assetName,
          page: null,
          width: canvas.width,
          height: canvas.height,
          threshold: thresholdValue,
          imageDataUrl: snippetDataUrl(canvas),
        })
        flagged = items.length
        pages = 1
        incoming.push(...items)
      } else {
        let pageCount = pdfPages
        if (!pageCount) {
          const { PDFDocument } = await import("pdf-lib")
          const doc = await PDFDocument.load(source.bytes, { ignoreEncryption: true })
          pageCount = doc.getPageCount()
          setPdfPages(source.bytes, pageCount)
        }
        const limit = Math.min(pageCount, MAX_PDF_PAGES_PER_SCAN)
        const { renderPdfPage } = await import("@/modules/seg-07-pdf-suite/lib/pdf-engine")
        for (let page = 1; page <= limit; page++) {
          setBusy(`Scanning page ${page}/${limit} for low-confidence lines...`)
          const rendered = await renderPdfPage(source.bytes, page, 1.5)
          const canvas = await canvasFromDataUrl(rendered.dataUrl)
          const result = await worker.recognize(canvas, {}, { text: true, blocks: true })
          const lines = collectLines(result.data.blocks)
          totalLines += lines.length
          const items = buildReviewItems({
            lines,
            sourceAssetId: source.assetId,
            sourceName: source.fileName,
            page,
            width: canvas.width,
            height: canvas.height,
            threshold: thresholdValue,
            imageDataUrl: snippetDataUrl(canvas),
            maxItems: 24,
          })
          flagged += items.length
          incoming.push(...items)
          pages = limit
        }
        if (pageCount > limit) {
          setScanNote(`Scanned the first ${limit} of ${pageCount} pages. Larger documents are intentionally capped per scan.`)
        }
      }
      setOcrQueue((prev) => mergeReviewItems(prev, incoming))
      const message = `Flagged ${flagged} low-confidence line(s) from ${totalLines} recognized line(s) across ${pages} page(s).`
      setScanNote((prev) => (prev ? `${message} ${prev}` : message))
      showToast(incoming.length > 0 ? message : `No OCR line fell below ${thresholdValue}% confidence.`)
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      setScanNote(`OCR scan failed: ${detail}`)
      showToast(`OCR scan failed: ${detail}`)
    } finally {
      if (worker) {
        try {
          await worker.terminate()
        } catch {
          // worker shutdown errors do not change the scan result
        }
      }
      setBusy(null)
    }
  }

  const exportJson = () => {
    if (ready.length === 0) {
      showToast(approvedOnly ? "Approve at least one OCR item before exporting." : "No OCR items to export.")
      return
    }
    const payload = reviewExport(ready)
    downloadBlob(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }), "ocr-review.json")
    showToast(`Exported ${ready.length} OCR review item(s) to ocr-review.json.`)
  }

  const exportText = () => {
    if (ready.length === 0) {
      showToast(approvedOnly ? "Approve at least one OCR item before exporting corrected text." : "No OCR items to export.")
      return
    }
    const text = reviewCorrectedText(ready)
    downloadBlob(new Blob([text], { type: "text/plain;charset=utf-8" }), "ocr-review-corrected.txt")
    showToast(`Exported corrected text for ${ready.length} item(s).`)
  }

  const indexRag = async () => {
    if (ready.length === 0) {
      showToast(approvedOnly ? "Approve at least one OCR item before indexing in RAG." : "No OCR items to index.")
      return
    }
    setRagBusy(true)
    setRagStatus(null)
    try {
      const docs = reviewRagDocuments(ready, source ? (source.kind === "image" ? source.assetName : source.fileName) : "ocr-review")
      if (docs.length === 0) {
        setRagStatus("No corrected text to index.")
        showToast("No corrected text to index.")
        return
      }
      let chunks = 0
      let indexed = 0
      const failures: string[] = []
      for (const doc of docs) {
        const res = await computePost<{ ok?: boolean; chunks_added?: number; title?: string }>("/api/rag/index/note", {
          title: doc.title,
          markdown: doc.markdown,
          path: doc.path,
        })
        if (!res.ok) {
          failures.push(`${doc.title}: ${res.error}`)
          continue
        }
        indexed += 1
        chunks += typeof res.data.chunks_added === "number" ? res.data.chunks_added : 0
      }
      const pages = docs.filter((doc) => doc.page !== null).length
      const summary = `Indexed ${indexed}/${docs.length} corrected document(s), ${chunks} chunk(s), ${pages} with page-level source links.`
      const full = failures.length ? `${summary} Failed: ${failures.join(" | ")}` : summary
      setRagStatus(full)
      showToast(full)
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      setRagStatus(`RAG indexing failed: ${detail}`)
      showToast(`RAG indexing failed: ${detail}`)
    } finally {
      setRagBusy(false)
    }
  }

  const filters: Array<{ id: FilterId; label: string }> = [
    { id: "all", label: `All ${counts.all}` },
    { id: "pending", label: `Pending ${counts.pending}` },
    { id: "approved", label: `Approved ${counts.approved}` },
    { id: "rejected", label: `Rejected ${counts.rejected}` },
  ]

  return (
    <div className={cn("flex h-full min-h-0 min-w-0 flex-col bg-card", className)} data-testid="ocr-review-panel">
      <div className="shrink-0 space-y-2 border-b border-border p-3">
        <div className="flex items-center gap-2">
          <ScanText className="size-4 text-primary" />
          <span className="text-xs font-semibold uppercase tracking-wide">OCR Review Queue</span>
          <span className="ml-auto rounded border border-border px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
            {counts.all} item(s) | {counts.pending} pending
          </span>
        </div>
        <div className="text-[10px] leading-relaxed text-muted-foreground">
          {sourceLabel ? (
            <>Source: {sourceLabel}. Tesseract.js recognizes lines; lines below the confidence threshold are queued for human correction.</>
          ) : (
            <>Load an image in DocScan or a PDF in PDF Suite to scan for low-confidence OCR lines. The queue below is shared by both segments.</>
          )}
        </div>
        <div className="flex flex-wrap items-end gap-1.5">
          <label className="flex flex-col gap-0.5 text-[10px] text-muted-foreground">
            Flag confidence below
            <input
              type="number"
              min={0}
              max={100}
              step={5}
              value={threshold}
              onChange={(event) => setThreshold(Number(event.target.value))}
              className="h-7 w-20 rounded-md border border-border bg-background px-1.5 font-mono text-[11px] text-foreground"
              aria-label="Confidence threshold"
              data-testid="ocr-threshold"
            />
          </label>
          <Button
            type="button"
            size="sm"
            className="h-7 gap-1.5 text-[11px]"
            disabled={!source || busy !== null}
            onClick={() => void runScan()}
            data-testid="ocr-scan"
          >
            <ScanText className="size-3.5" />
            {busy ? "Scanning..." : "Scan source"}
          </Button>
        </div>
        {busy ? (
          <div className="rounded-md border border-border bg-muted/30 px-2 py-1.5 text-[11px] text-muted-foreground" data-testid="ocr-busy">
            {busy}
          </div>
        ) : null}
        {scanNote ? (
          <div className="rounded-md border border-border bg-muted/30 px-2 py-1.5 text-[10px] text-muted-foreground" data-testid="ocr-scan-note">
            {scanNote}
          </div>
        ) : null}
        <div className="flex flex-wrap gap-1">
          {filters.map((entry) => (
            <button
              key={entry.id}
              type="button"
              onClick={() => setFilter(entry.id)}
              aria-pressed={filter === entry.id}
              className={cn(
                "rounded-md border px-2 py-1 text-[10px] font-medium transition-colors",
                filter === entry.id
                  ? "border-primary bg-primary/15 text-foreground"
                  : "border-border bg-muted/20 text-muted-foreground hover:text-foreground",
              )}
            >
              {entry.label}
            </button>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3" data-testid="ocr-queue">
        {visible.length === 0 ? (
          <div className="rounded-lg border border-dashed border-border p-4 text-center text-[11px] text-muted-foreground">
            {counts.all === 0
              ? "No OCR review items yet. Scan a source to flag low-confidence lines."
              : `No ${filter === "all" ? "" : filter} items in the queue.`}
          </div>
        ) : (
          visible.map((item, index) => {
            const edited = item.text !== item.originalText
            return (
              <article
                key={item.id}
                className="space-y-1.5 rounded-lg border border-border bg-muted/20 p-2.5"
                data-testid="ocr-review-item"
                data-status={item.status}
              >
                <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                  <span className="font-semibold text-foreground">
                    #{index + 1} | {item.sourceName}
                    {item.page !== null ? ` | page ${item.page}` : ""}
                  </span>
                  <span className="rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 font-mono text-amber-600 dark:text-amber-400">
                    OCR {item.confidence.toFixed(1)}%
                  </span>
                  <span className={cn("rounded border px-1.5 py-0.5 capitalize", statusBadge(item.status))}>{item.status}</span>
                  {edited ? (
                    <span className="rounded border border-primary/40 bg-primary/10 px-1.5 py-0.5 text-primary">edited</span>
                  ) : null}
                </div>
                <SnippetPreview item={item} />
                <label className="block space-y-1">
                  <span className="text-[10px] text-muted-foreground">
                    Corrected text {item.crop ? `(region y ${(item.crop.y * 100).toFixed(1)}%, h ${(item.crop.h * 100).toFixed(1)}%)` : ""}
                  </span>
                  <textarea
                    value={item.text}
                    rows={2}
                    onChange={(event) => setOcrQueue((prev) => updateReviewItemText(prev, item.id, event.target.value))}
                    className="w-full resize-y rounded-md border border-border bg-background px-2 py-1.5 font-mono text-[11px] text-foreground"
                    aria-label={`Corrected OCR text for ${item.sourceName}${item.page !== null ? ` page ${item.page}` : ""}`}
                    data-testid="ocr-review-text"
                  />
                </label>
                {edited ? (
                  <div className="truncate font-mono text-[10px] text-muted-foreground" title={item.originalText}>
                    Original: {item.originalText}
                  </div>
                ) : null}
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    size="xs"
                    variant={item.status === "approved" ? "default" : "outline"}
                    className="h-6 gap-1 text-[10px]"
                    onClick={() => setOcrQueue((prev) => setReviewItemStatus(prev, item.id, "approved"))}
                    data-testid="ocr-approve"
                  >
                    <Check className="size-3" />
                    Approve
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    className="h-6 gap-1 text-[10px]"
                    onClick={() => setOcrQueue((prev) => setReviewItemStatus(prev, item.id, "rejected"))}
                    data-testid="ocr-reject"
                  >
                    <X className="size-3" />
                    Reject
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    className="ml-auto h-6 gap-1 px-1.5 text-[10px] text-muted-foreground"
                    onClick={() => setOcrQueue((prev) => removeReviewItem(prev, item.id))}
                    aria-label="Remove OCR item"
                    data-testid="ocr-remove"
                  >
                    <Trash2 className="size-3" />
                  </Button>
                </div>
              </article>
            )
          })
        )}
      </div>

      <div className="shrink-0 space-y-2 border-t border-border p-3">
        <label className="flex items-start gap-2 text-[10px] text-muted-foreground">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={approvedOnly}
            onChange={(event) => setApprovedOnly(event.target.checked)}
            data-testid="ocr-approved-only"
          />
          <span>
            Use approved items only ({ready.length} ready). Corrected text keeps each item linked to its source page and region; rejected items are always excluded.
          </span>
        </label>
        <div className="flex flex-wrap gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 gap-1.5 text-[11px]"
            disabled={ready.length === 0}
            onClick={exportJson}
            data-testid="ocr-export-json"
          >
            <Download className="size-3.5" />
            Export JSON
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 gap-1.5 text-[11px]"
            disabled={ready.length === 0}
            onClick={exportText}
            data-testid="ocr-export-text"
          >
            <FileText className="size-3.5" />
            Export text
          </Button>
          <Button
            type="button"
            size="sm"
            className="h-7 gap-1.5 text-[11px]"
            disabled={ready.length === 0 || ragBusy}
            onClick={() => void indexRag()}
            data-testid="ocr-index-rag"
          >
            <Database className="size-3.5" />
            {ragBusy ? "Indexing..." : "Index in local RAG"}
          </Button>
        </div>
        {ragStatus ? (
          <div className="rounded-md border border-border bg-muted/30 px-2 py-1.5 text-[10px] text-muted-foreground" data-testid="ocr-rag-status">
            {ragStatus}
          </div>
        ) : null}
      </div>
    </div>
  )
}
