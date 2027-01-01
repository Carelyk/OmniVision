import type { RecipeStep, SegmentId } from "./types"

/** One recorded operation that produced or touched an asset. */
export interface ProvenanceRecord {
  id: string
  /** Asset produced (or last known id for in-place work). */
  assetId: string
  assetName: string
  segment: SegmentId | "external"
  op: string
  label: string
  params: Record<string, unknown>
  inputs: string[]
  inputNames: string[]
  toolVersion: string
  modelVersion?: string
  createdAt: number
}

export interface ProvenanceInput {
  assetId: string
  assetName: string
  segment: SegmentId | "external"
  op: string
  label?: string
  params?: Record<string, unknown>
  inputs?: string[]
  inputNames?: string[]
  toolVersion?: string
  modelVersion?: string
  createdAt?: number
}

const SENSITIVE_KEY = /(path|file|dir|folder|user|host|machine|token|secret|password|credential)/i
const WINDOWS_ABS = /^[A-Za-z]:[\\/]/
const POSIX_ABS = /^\/(?:Users|home|root|tmp|var|etc|mnt|opt)\//
const MAX_PARAM_LENGTH = 240

let provenanceCounter = 0

export function newProvenanceId(): string {
  provenanceCounter += 1
  return `prov-${Date.now().toString(36)}-${provenanceCounter.toString(36)}`
}

export const TOOL_VERSION = "omnivision-2.0"

export function createProvenanceRecord(input: ProvenanceInput): ProvenanceRecord {
  return {
    id: newProvenanceId(),
    assetId: input.assetId,
    assetName: input.assetName,
    segment: input.segment,
    op: input.op,
    label: input.label ?? input.op,
    params: sanitizeParams(input.params ?? {}),
    inputs: [...(input.inputs ?? [])],
    inputNames: [...(input.inputNames ?? [])],
    toolVersion: input.toolVersion ?? TOOL_VERSION,
    modelVersion: input.modelVersion,
    createdAt: input.createdAt ?? Date.now(),
  }
}

/** Remove keys that look like paths or secrets and truncate long strings. */
export function sanitizeParams(params: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(params)) {
    if (SENSITIVE_KEY.test(key)) continue
    out[key] = sanitizeValue(value)
  }
  return out
}

function sanitizeValue(value: unknown): unknown {
  if (typeof value === "string") {
    const trimmed = value.length > MAX_PARAM_LENGTH ? `${value.slice(0, MAX_PARAM_LENGTH)}...` : value
    if (WINDOWS_ABS.test(trimmed) || POSIX_ABS.test(trimmed)) return "[redacted-path]"
    return trimmed
  }
  if (typeof value === "number" || typeof value === "boolean" || value === null) return value
  if (Array.isArray(value)) return value.slice(0, 32).map(sanitizeValue)
  if (typeof value === "object") return sanitizeParams(value as Record<string, unknown>)
  return undefined
}

/** Every record whose output reaches `assetId`, oldest first. */
export function buildLineage(records: ProvenanceRecord[], assetId: string): ProvenanceRecord[] {
  const byAsset = new Map<string, ProvenanceRecord[]>()
  for (const record of records) {
    const list = byAsset.get(record.assetId) ?? []
    list.push(record)
    byAsset.set(record.assetId, list)
  }
  const seen = new Set<string>()
  const ordered: ProvenanceRecord[] = []
  const visit = (id: string) => {
    if (seen.has(id)) return
    seen.add(id)
    const list = (byAsset.get(id) ?? []).slice().sort((a, b) => a.createdAt - b.createdAt)
    for (const record of list) {
      for (const input of record.inputs) visit(input)
      ordered.push(record)
    }
  }
  visit(assetId)
  return ordered
}

export function lineageInputAssets(records: ProvenanceRecord[], assetId: string): string[] {
  const ids: string[] = []
  for (const record of buildLineage(records, assetId)) {
    if (record.assetId !== assetId) ids.push(record.assetId)
    for (const input of record.inputs) if (input !== assetId && !ids.includes(input)) ids.push(input)
  }
  return ids
}

const NON_REPLAYABLE = new Set(["import", "strip-metadata", "export", "observe", "edit"])

/** Turn the lineage of an asset into replayable Recipe steps (image operations only). */
export function lineageRecipe(records: ProvenanceRecord[], assetId: string): { name: string; steps: RecipeStep[] } | null {
  const chain = buildLineage(records, assetId)
  if (chain.length === 0) return null
  const steps: RecipeStep[] = []
  for (const record of chain) {
    if (record.segment === "external") continue
    if (NON_REPLAYABLE.has(record.op)) continue
    steps.push({ segment: record.segment, op: record.op, params: { ...record.params } })
  }
  if (steps.length === 0) return null
  const last = chain[chain.length - 1]
  return { name: `Provenance replay: ${last.label}`, steps }
}

export interface ProvenanceExport {
  format: "omnivision-provenance"
  version: 1
  exportedAt: string
  assetId: string
  includesSensitiveMetadata: boolean
  records: ProvenanceRecord[]
}

export function provenanceExport(
  records: ProvenanceRecord[],
  assetId: string,
  includeSensitiveMetadata: boolean,
): ProvenanceExport {
  const chain = buildLineage(records, assetId)
  const projected = includeSensitiveMetadata
    ? chain.map((record) => ({ ...record }))
    : chain.map((record) => ({ ...record, params: sanitizeParams(record.params) }))
  return {
    format: "omnivision-provenance",
    version: 1,
    exportedAt: new Date().toISOString(),
    assetId,
    includesSensitiveMetadata: includeSensitiveMetadata,
    records: projected,
  }
}

export function segmentLabel(segment: SegmentId | "external"): string {
  switch (segment) {
    case "seg-01-pixelglyph":
      return "PixelGlyph"
    case "seg-02-tone-frequency":
      return "Tone & Frequency"
    case "seg-03-features-seg":
      return "Features & Seg"
    case "seg-04-docscan-ocr":
      return "DocScan & OCR"
    case "seg-05-motion-3d-domain":
      return "Motion & 3D"
    case "seg-06-tool-hub":
      return "Tool Hub"
    case "seg-07-pdf-suite":
      return "PDF Suite"
    default:
      return "External"
  }
}

export function sanitizeProvenanceList(raw: unknown): ProvenanceRecord[] {
  if (!Array.isArray(raw)) return []
  const out: ProvenanceRecord[] = []
  const ids = new Set<string>()
  const segments = new Set<string>([
    "external",
    "seg-01-pixelglyph",
    "seg-02-tone-frequency",
    "seg-03-features-seg",
    "seg-04-docscan-ocr",
    "seg-05-motion-3d-domain",
    "seg-06-tool-hub",
    "seg-07-pdf-suite",
  ])
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue
    const rec = entry as Record<string, unknown>
    if (typeof rec.assetId !== "string" || typeof rec.op !== "string") continue
    let id = typeof rec.id === "string" && rec.id ? rec.id : newProvenanceId()
    if (ids.has(id)) id = newProvenanceId()
    ids.add(id)
    const segment = typeof rec.segment === "string" && segments.has(rec.segment) ? (rec.segment as ProvenanceRecord["segment"]) : "external"
    out.push({
      id,
      assetId: rec.assetId,
      assetName: typeof rec.assetName === "string" && rec.assetName ? rec.assetName : rec.assetId,
      segment,
      op: rec.op,
      label: typeof rec.label === "string" && rec.label ? rec.label : rec.op,
      params: rec.params && typeof rec.params === "object" ? sanitizeParams(rec.params as Record<string, unknown>) : {},
      inputs: Array.isArray(rec.inputs) ? rec.inputs.filter((x): x is string => typeof x === "string") : [],
      inputNames: Array.isArray(rec.inputNames) ? rec.inputNames.filter((x): x is string => typeof x === "string") : [],
      toolVersion: typeof rec.toolVersion === "string" ? rec.toolVersion : TOOL_VERSION,
      modelVersion: typeof rec.modelVersion === "string" ? rec.modelVersion : undefined,
      createdAt: typeof rec.createdAt === "number" && Number.isFinite(rec.createdAt) ? rec.createdAt : Date.now(),
    })
    if (out.length > 500) break
  }
  return out
}
