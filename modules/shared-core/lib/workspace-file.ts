import { get, set } from "idb-keyval"
import type { Recipe, SegmentId } from "@/modules/shared-core/lib/types"
import type { ProvenanceRecord } from "@/modules/shared-core/lib/provenance"
import type { OcrReviewItem } from "@/modules/shared-core/lib/ocr-review"
import type { FrameAnnotationProject } from "@/modules/shared-core/lib/frame-annotations"

export interface WorkspaceAssetRecord {
  id: string
  name: string
  kind: string
  mime: string
  dataB64: string
  source: string
  width?: number
  height?: number
  pages?: number
  text?: string
}

export interface WorkspaceSnapshot {
  format: "omnivision-workspace"
  version: 2
  savedAt: string
  segment: SegmentId
  activeAssetId: string | null
  assets: WorkspaceAssetRecord[]
  recipes: Recipe[]
  undoDepth: number
  redoDepth: number
  undoStacks?: { past: unknown[]; present: unknown | null; future: unknown[] }
  /** Segment-specific editor state (PixelGlyph stores settings, layers, colors and timeline here). */
  segmentState?: unknown
  /** Per-asset provenance lineage (OmniVision v2). */
  provenance?: ProvenanceRecord[]
  /** Shared OCR review queue used by DocScan and PDF Suite (OmniVision v2). */
  ocrQueue?: OcrReviewItem[]
  /** Frame annotation / tracking corrections for Motion & 3D (OmniVision v2). */
  annotationProject?: FrameAnnotationProject | null
  /** Set when the snapshot was produced by migrating an older workspace file. */
  migratedFrom?: 1
}

const AUTOSAVE_KEY = "omnivision:autosave:v1"
const SUPPORTED_VERSIONS = new Set([1, 2])

/**
 * Validate a workspace object of any supported version.
 * Version 1 files are migrated forward: the v1 fields are preserved and `segmentState` stays
 * undefined so the segment falls back to safe defaults. Unknown/corrupt files return null.
 */
export function validateSnapshot(raw: unknown): WorkspaceSnapshot | null {
  if (!raw || typeof raw !== "object") return null
  const obj = raw as Partial<WorkspaceSnapshot> & { version?: unknown }
  if (obj.format !== "omnivision-workspace") return null
  if (typeof obj.version !== "number" || !SUPPORTED_VERSIONS.has(obj.version)) return null
  if (!obj.segment || !Array.isArray(obj.assets) || !Array.isArray(obj.recipes)) return null
  const version = obj.version as number
  const base = obj as WorkspaceSnapshot
  if (version === 1) {
    return {
      ...base,
      version: 2,
      migratedFrom: 1,
      segmentState: undefined,
    }
  }
  return base
}

export function parseWorkspaceFile(text: string): WorkspaceSnapshot {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error("Workspace file is not valid JSON.")
  }
  const snapshot = validateSnapshot(parsed)
  if (!snapshot) {
    throw new Error("File is not an OmniVision .omnivision workspace (expected format omnivision-workspace v1 or v2).")
  }
  return snapshot
}

export async function serializeWorkspaceWithAssets(
  base: {
    segment: SegmentId
    activeAssetId: string | null
    recipes: Recipe[]
    undoDepth: number
    redoDepth: number
    undoStacks?: { past: unknown[]; present: unknown | null; future: unknown[] }
    segmentState?: unknown
    provenance?: ProvenanceRecord[]
    ocrQueue?: OcrReviewItem[]
    annotationProject?: FrameAnnotationProject | null
    assets: Array<{ id: string; name: string; kind: string; mime: string; blob: Blob; source: string; width?: number; height?: number; pages?: number; text?: string }>
  },
): Promise<WorkspaceSnapshot> {
  const records: WorkspaceAssetRecord[] = []
  for (const asset of base.assets) {
    const bytes = new Uint8Array(await asset.blob.arrayBuffer())
    let binary = ""
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    }
    records.push({
      id: asset.id,
      name: asset.name,
      kind: asset.kind,
      mime: asset.mime,
      dataB64: btoa(binary),
      source: asset.source,
      width: asset.width,
      height: asset.height,
      pages: asset.pages,
      text: asset.text,
    })
  }
  return {
    format: "omnivision-workspace",
    version: 2,
    savedAt: new Date().toISOString(),
    segment: base.segment,
    activeAssetId: base.activeAssetId,
    assets: records,
    recipes: base.recipes,
    undoDepth: base.undoDepth,
    redoDepth: base.redoDepth,
    undoStacks: base.undoStacks,
    segmentState: base.segmentState ?? undefined,
    provenance: base.provenance ?? undefined,
    ocrQueue: base.ocrQueue ?? undefined,
    annotationProject: base.annotationProject ?? undefined,
  }
}

export function decodeAssetRecord(record: WorkspaceAssetRecord): Blob {
  const binary = atob(record.dataB64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return new Blob([bytes], { type: record.mime || "application/octet-stream" })
}

export async function saveAutosave(snapshot: WorkspaceSnapshot): Promise<void> {
  try {
    await set(AUTOSAVE_KEY, snapshot)
  } catch {
    // IndexedDB unavailable (private mode); manual .omnivision download still works.
  }
}

export async function loadAutosave(): Promise<WorkspaceSnapshot | null> {
  try {
    const raw = await get<unknown>(AUTOSAVE_KEY)
    return validateSnapshot(raw)
  } catch {
    return null
  }
}

export async function clearAutosave(): Promise<void> {
  try {
    await set(AUTOSAVE_KEY, null)
  } catch {
    // ignore
  }
}

export function downloadWorkspace(snapshot: WorkspaceSnapshot): void {
  const json = JSON.stringify(snapshot, null, 2)
  const blob = new Blob([json], { type: "application/json" })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.download = `omnivision-${snapshot.savedAt.slice(0, 19).replace(/[:T]/g, "-")}.omnivision`
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
