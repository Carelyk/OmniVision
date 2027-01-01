export interface OcrWordLike {
  text: string
  confidence: number
  bbox?: { x0: number; y0: number; x1: number; y1: number }
}

export interface OcrLineLike {
  text: string
  confidence: number
  bbox: { x0: number; y0: number; x1: number; y1: number }
}

export interface OcrCrop {
  x: number
  y: number
  w: number
  h: number
}

export interface OcrReviewItem {
  id: string
  sourceAssetId: string | null
  sourceName: string
  page: number | null
  crop: OcrCrop | null
  /** Normalized image used for the snippet preview (downscaled page or document). */
  imageDataUrl?: string
  text: string
  originalText: string
  confidence: number
  status: "pending" | "approved" | "rejected"
  createdAt: number
}

export interface BuildReviewItemsInput {
  words?: OcrWordLike[]
  lines?: OcrLineLike[]
  sourceAssetId: string | null
  sourceName: string
  page: number | null
  width: number
  height: number
  threshold: number
  imageDataUrl?: string
  maxItems?: number
}

export interface ReviewRagDocument {
  title: string
  markdown: string
  path: string
  page: number | null
  chunkCount: number
}

let reviewCounter = 0

export function newReviewId(): string {
  reviewCounter += 1
  return `ocr-${Date.now().toString(36)}-${reviewCounter.toString(36)}`
}

export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.min(1, Math.max(0, value))
}

/** Group OCR words into horizontal lines using their bounding boxes. */
export function groupWordsIntoLines(words: OcrWordLike[]): OcrLineLike[] {
  const usable = words
    .filter((word) => word && typeof word.text === "string" && word.text.trim().length > 0)
    .map((word) => ({
      text: word.text.trim(),
      confidence: Number.isFinite(word.confidence) ? word.confidence : 0,
      bbox: word.bbox ?? { x0: 0, y0: 0, x1: 0, y1: 0 },
    }))
  if (usable.length === 0) return []
  const withHeight = usable.map((word) => ({
    ...word,
    cy: (word.bbox.y0 + word.bbox.y1) / 2,
    height: Math.max(1, word.bbox.y1 - word.bbox.y0),
  }))
  withHeight.sort((a, b) => a.cy - b.cy || a.bbox.x0 - b.bbox.x0)
  const lines: typeof withHeight[] = []
  for (const word of withHeight) {
    let placed = false
    for (const line of lines) {
      const ref = line[0]
      const tolerance = Math.max(ref.height, word.height) * 0.6
      if (Math.abs(word.cy - ref.cy) <= tolerance) {
        line.push(word)
        placed = true
        break
      }
    }
    if (!placed) lines.push([word])
  }
  return lines
    .map((line) => {
      const ordered = line.slice().sort((a, b) => a.bbox.x0 - b.bbox.x0)
      const x0 = Math.min(...ordered.map((w) => w.bbox.x0))
      const y0 = Math.min(...ordered.map((w) => w.bbox.y0))
      const x1 = Math.max(...ordered.map((w) => w.bbox.x1))
      const y1 = Math.max(...ordered.map((w) => w.bbox.y1))
      const confidence = ordered.reduce((acc, w) => acc + w.confidence, 0) / ordered.length
      return {
        text: ordered.map((w) => w.text).join(" "),
        confidence,
        bbox: { x0, y0, x1, y1 },
      }
    })
    .sort((a, b) => a.bbox.y0 - b.bbox.y0 || a.bbox.x0 - b.bbox.x0)
}

export function normalizeCrop(bbox: OcrLineLike["bbox"], width: number, height: number): OcrCrop | null {
  if (width <= 0 || height <= 0) return null
  const x = clamp01(bbox.x0 / width)
  const y = clamp01(bbox.y0 / height)
  const x1 = clamp01(bbox.x1 / width)
  const y1 = clamp01(bbox.y1 / height)
  const w = Math.max(0.001, x1 - x)
  const h = Math.max(0.001, y1 - y)
  return { x, y, w: Math.min(w, 1 - x), h: Math.min(h, 1 - y) }
}

/** Build review queue items for every OCR line below the confidence threshold. */
export function buildReviewItems(input: BuildReviewItemsInput): OcrReviewItem[] {
  const lines = input.lines && input.lines.length > 0 ? input.lines : groupWordsIntoLines(input.words ?? [])
  const createdAt = Date.now()
  const maxItems = input.maxItems ?? 60
  const items: OcrReviewItem[] = []
  for (const line of lines) {
    if (line.confidence >= input.threshold) continue
    const text = line.text.trim()
    if (!text) continue
    items.push({
      id: newReviewId(),
      sourceAssetId: input.sourceAssetId,
      sourceName: input.sourceName,
      page: input.page,
      crop: normalizeCrop(line.bbox, input.width, input.height),
      imageDataUrl: input.imageDataUrl,
      text,
      originalText: text,
      confidence: Math.round(line.confidence * 10) / 10,
      status: "pending",
      createdAt: createdAt + items.length,
    })
  }
  return items.slice(0, maxItems)
}

/** Merge freshly scanned items into an existing queue without duplicating source+text. */
export function mergeReviewItems(existing: OcrReviewItem[], incoming: OcrReviewItem[]): OcrReviewItem[] {
  const seen = new Set(existing.map((item) => `${item.sourceName}|${item.page ?? ""}|${item.crop ? Math.round(item.crop.y * 1000) : ""}|${item.originalText}`))
  const next = existing.slice()
  for (const item of incoming) {
    const key = `${item.sourceName}|${item.page ?? ""}|${item.crop ? Math.round(item.crop.y * 1000) : ""}|${item.originalText}`
    if (seen.has(key)) continue
    seen.add(key)
    next.push(item)
  }
  return next.slice(0, 200)
}

export function updateReviewItemText(items: OcrReviewItem[], id: string, text: string): OcrReviewItem[] {
  return items.map((item) => (item.id === id ? { ...item, text, status: "pending" as const } : item))
}

export function setReviewItemStatus(items: OcrReviewItem[], id: string, status: OcrReviewItem["status"]): OcrReviewItem[] {
  return items.map((item) => (item.id === id ? { ...item, text: item.text.trim(), status } : item))
}

export function removeReviewItem(items: OcrReviewItem[], id: string): OcrReviewItem[] {
  return items.filter((item) => item.id !== id)
}

export function pendingReviewCount(items: OcrReviewItem[]): number {
  return items.filter((item) => item.status === "pending").length
}

function groupBySourcePage(items: OcrReviewItem[]): Map<string, { sourceName: string; page: number | null; items: OcrReviewItem[] }> {
  const groups = new Map<string, { sourceName: string; page: number | null; items: OcrReviewItem[] }>()
  const usable = items
    .filter((item) => item.status !== "rejected")
    .slice()
    .sort((a, b) => (a.page ?? 0) - (b.page ?? 0) || a.createdAt - b.createdAt)
  for (const item of usable) {
    const key = `${item.sourceName}|${item.page ?? "single"}`
    const group = groups.get(key) ?? { sourceName: item.sourceName, page: item.page, items: [] }
    group.items.push(item)
    groups.set(key, group)
  }
  return groups
}

/** Corrected text ready for export: approved and pending (edited) items, grouped by source page. */
export function reviewCorrectedText(items: OcrReviewItem[]): string {
  const groups = [...groupBySourcePage(items).values()]
  return groups
    .map((group) => {
      const body = group.items.map((item) => item.text.trim()).filter(Boolean).join("\n")
      return group.page !== null ? `--- Page ${group.page} ---\n${body}` : body
    })
    .filter(Boolean)
    .join("\n\n")
}

/** Documents for the RAG bridge; every document keeps a link back to its source page and region. */
export function reviewRagDocuments(items: OcrReviewItem[], fallbackName = "ocr-review"): ReviewRagDocument[] {
  const docs: ReviewRagDocument[] = []
  for (const group of groupBySourcePage(items).values()) {
    const body = group.items
      .map((item) => {
        const region = item.crop ? ` (region y ${(item.crop.y * 100).toFixed(1)}% h ${(item.crop.h * 100).toFixed(1)}%)` : ""
        const corrected = item.text !== item.originalText ? " [corrected]" : ""
        return `${item.text.trim()}${corrected}${region}`
      })
      .filter(Boolean)
      .join("\n")
    if (!body.trim()) continue
    const source = group.sourceName || fallbackName
    const pageLabel = group.page !== null ? ` page ${group.page}` : ""
    const pageSlug = group.page !== null ? `page-${group.page}` : "page-single"
    docs.push({
      title: `OCR review: ${source}${pageLabel}`,
      markdown: `Source: ${source}${pageLabel}\n\n${body}`,
      path: `ocr-review/${source}/${pageSlug}`,
      page: group.page,
      chunkCount: group.items.length,
    })
  }
  return docs
}

export interface OcrReviewExport {
  format: "omnivision-ocr-review"
  version: 1
  exportedAt: string
  correctedText: string
  items: Array<{
    id: string
    sourceName: string
    sourceAssetId: string | null
    page: number | null
    crop: OcrCrop | null
    originalText: string
    correctedText: string
    confidence: number
    status: OcrReviewItem["status"]
  }>
}

export function reviewExport(items: OcrReviewItem[]): OcrReviewExport {
  return {
    format: "omnivision-ocr-review",
    version: 1,
    exportedAt: new Date().toISOString(),
    correctedText: reviewCorrectedText(items),
    items: items.map((item) => ({
      id: item.id,
      sourceName: item.sourceName,
      sourceAssetId: item.sourceAssetId,
      page: item.page,
      crop: item.crop,
      originalText: item.originalText,
      correctedText: item.text,
      confidence: item.confidence,
      status: item.status,
    })),
  }
}

function isCrop(value: unknown): value is OcrCrop {
  if (!value || typeof value !== "object") return false
  const c = value as Record<string, unknown>
  return typeof c.x === "number" && typeof c.y === "number" && typeof c.w === "number" && typeof c.h === "number"
}

export function sanitizeOcrReview(raw: unknown): OcrReviewItem[] {
  if (!Array.isArray(raw)) return []
  const out: OcrReviewItem[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue
    const obj = entry as Record<string, unknown>
    if (typeof obj.text !== "string") continue
    out.push({
      id: typeof obj.id === "string" && obj.id ? obj.id : newReviewId(),
      sourceAssetId: typeof obj.sourceAssetId === "string" ? obj.sourceAssetId : null,
      sourceName: typeof obj.sourceName === "string" ? obj.sourceName : "unknown",
      page: typeof obj.page === "number" && Number.isFinite(obj.page) ? obj.page : null,
      crop: isCrop(obj.crop) ? { x: clamp01(obj.crop.x), y: clamp01(obj.crop.y), w: clamp01(obj.crop.w), h: clamp01(obj.crop.h) } : null,
      imageDataUrl: typeof obj.imageDataUrl === "string" && obj.imageDataUrl.startsWith("data:image/") ? obj.imageDataUrl : undefined,
      text: obj.text,
      originalText: typeof obj.originalText === "string" ? obj.originalText : obj.text,
      confidence: typeof obj.confidence === "number" && Number.isFinite(obj.confidence) ? obj.confidence : 0,
      status: obj.status === "approved" || obj.status === "rejected" ? obj.status : "pending",
      createdAt: typeof obj.createdAt === "number" && Number.isFinite(obj.createdAt) ? obj.createdAt : Date.now(),
    })
    if (out.length >= 200) break
  }
  return out
}
