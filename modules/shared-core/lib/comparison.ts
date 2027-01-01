import { applyVisionOp, type RawImage } from "./vision-ops"
import type { RecipeStep } from "./types"

export interface ComparisonCandidate {
  id: string
  label: string
  op: string
  params: Record<string, unknown>
}

export interface ComparisonMetrics {
  width: number
  height: number
  meanLuma: number
  lumaStd: number
  edgeDensity: number
  changedRatio: number
  psnr: number | null
  ssim: number
}

export interface ComparisonRun {
  candidate: ComparisonCandidate
  ok: boolean
  applied: boolean
  error?: string
  note?: string
  elapsedMs: number
  metrics: ComparisonMetrics
  image: RawImage | null
}

export interface ComparisonResult {
  source: { width: number; height: number; meanLuma: number }
  runs: ComparisonRun[]
}

export interface ComparisonLabState {
  sourceAssetId: string | null
  sourceName: string
  candidates: ComparisonCandidate[]
  selectedId: string | null
  ranAt: number | null
  runCount: number
}

export const MAX_COMPARISON_CANDIDATES = 8

export function lumaAt(image: RawImage, index: number): number {
  return 0.2126 * image.data[index] + 0.7152 * image.data[index + 1] + 0.0722 * image.data[index + 2]
}

export function meanLuma(image: RawImage): number {
  const pixels = Math.floor(Math.min(image.data.length, image.width * image.height * 4) / 4)
  if (pixels <= 0) return 0
  let sum = 0
  for (let p = 0; p < pixels; p++) sum += lumaAt(image, p * 4)
  return sum / pixels
}

/** Compute comparison metrics of `result` relative to `source`. Pure and deterministic except elapsed time. */
export function computeMetrics(source: RawImage, result: RawImage): ComparisonMetrics {
  const width = result.width
  const height = result.height
  const pixels = width * height
  const sameSize = source.width === result.width && source.height === result.height
  const lumas = new Float64Array(pixels)
  let sum = 0
  for (let p = 0; p < pixels; p++) {
    const v = lumaAt(result, p * 4)
    lumas[p] = v
    sum += v
  }
  const mean = pixels ? sum / pixels : 0
  let variance = 0
  for (let p = 0; p < pixels; p++) variance += (lumas[p] - mean) ** 2
  const std = pixels ? Math.sqrt(variance / pixels) : 0

  let edges = 0
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x
      const gx = lumas[i + 1] - lumas[i - 1]
      const gy = lumas[i + width] - lumas[i - width]
      if (Math.sqrt(gx * gx + gy * gy) > 40) edges++
    }
  }
  const interior = Math.max(1, (width - 2) * (height - 2))
  const edgeDensity = edges / interior

  let changedRatio = 1
  let psnr: number | null = null
  let ssim = 0
  if (sameSize && pixels > 0) {
    let changed = 0
    let mse = 0
    for (let p = 0; p < pixels; p++) {
      const i = p * 4
      let pixelChanged = false
      for (let c = 0; c < 3; c++) {
        const d = (source.data[i + c] - result.data[i + c]) / 255
        mse += d * d
        if (Math.abs(d) > 2 / 255) pixelChanged = true
      }
      if (pixelChanged) changed++
    }
    changedRatio = changed / pixels
    mse /= pixels * 3
    psnr = mse === 0 ? null : 10 * Math.log10(1 / mse)
    ssim = globalSsim(source, result, pixels)
  }
  return { width, height, meanLuma: mean, lumaStd: std, edgeDensity, changedRatio, psnr, ssim }
}

function globalSsim(a: RawImage, b: RawImage, pixels: number): number {
  let muA = 0
  let muB = 0
  for (let p = 0; p < pixels; p++) {
    muA += lumaAt(a, p * 4)
    muB += lumaAt(b, p * 4)
  }
  muA /= pixels
  muB /= pixels
  let varA = 0
  let varB = 0
  let cov = 0
  for (let p = 0; p < pixels; p++) {
    const da = lumaAt(a, p * 4) - muA
    const db = lumaAt(b, p * 4) - muB
    varA += da * da
    varB += db * db
    cov += da * db
  }
  varA /= pixels
  varB /= pixels
  cov /= pixels
  const c1 = (0.01 * 255) ** 2
  const c2 = (0.03 * 255) ** 2
  return ((2 * muA * muB + c1) * (2 * cov + c2)) / ((muA * muA + muB * muB + c1) * (varA + varB + c2))
}

/** Run every candidate on the same source image and keep its output plus metrics. */
export function runComparison(source: RawImage, candidates: ComparisonCandidate[]): ComparisonResult {
  const runs: ComparisonRun[] = []
  for (const candidate of candidates.slice(0, MAX_COMPARISON_CANDIDATES)) {
    const startedAt = typeof performance !== "undefined" ? performance.now() : Date.now()
    try {
      const out = applyVisionOp(source, candidate.op, candidate.params)
      const elapsedMs = (typeof performance !== "undefined" ? performance.now() : Date.now()) - startedAt
      runs.push({
        candidate,
        ok: out.applied,
        applied: out.applied,
        note: out.note,
        elapsedMs,
        metrics: computeMetrics(source, out.image),
        image: out.image,
      })
    } catch (error) {
      runs.push({
        candidate,
        ok: false,
        applied: false,
        error: error instanceof Error ? error.message : String(error),
        elapsedMs: 0,
        metrics: computeMetrics(source, source),
        image: null,
      })
    }
  }
  return {
    source: { width: source.width, height: source.height, meanLuma: meanLuma(source) },
    runs,
  }
}

export function comparisonSteps(
  candidates: ComparisonCandidate[],
  selectedId?: string | null,
  segment: "seg-02-tone-frequency" | "seg-03-features-seg" = "seg-02-tone-frequency",
): RecipeStep[] {
  const picked = selectedId ? candidates.filter((c) => c.id === selectedId) : candidates
  return picked.map((candidate) => ({
    segment,
    op: candidate.op,
    params: { ...candidate.params },
  }))
}

export function sanitizeComparisonLabState(raw: unknown): ComparisonLabState | null {
  if (!raw || typeof raw !== "object") return null
  const obj = raw as Record<string, unknown>
  const candidates: ComparisonCandidate[] = []
  if (Array.isArray(obj.candidates)) {
    for (const entry of obj.candidates.slice(0, MAX_COMPARISON_CANDIDATES)) {
      if (!entry || typeof entry !== "object") continue
      const c = entry as Record<string, unknown>
      if (typeof c.id !== "string" || typeof c.op !== "string" || typeof c.label !== "string") continue
      candidates.push({
        id: c.id,
        label: c.label,
        op: c.op,
        params: c.params && typeof c.params === "object" ? { ...(c.params as Record<string, unknown>) } : {},
      })
    }
  }
  return {
    sourceAssetId: typeof obj.sourceAssetId === "string" ? obj.sourceAssetId : null,
    sourceName: typeof obj.sourceName === "string" ? obj.sourceName : "",
    candidates,
    selectedId: typeof obj.selectedId === "string" ? obj.selectedId : null,
    ranAt: typeof obj.ranAt === "number" && Number.isFinite(obj.ranAt) ? obj.ranAt : null,
    runCount: typeof obj.runCount === "number" && Number.isFinite(obj.runCount) ? obj.runCount : 0,
  }
}

export function formatMetric(value: number | null, digits = 2): string {
  if (value === null || !Number.isFinite(value)) return "inf"
  return value.toFixed(digits)
}
