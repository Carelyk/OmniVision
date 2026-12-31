import { get, set } from "idb-keyval"
import type { Recipe, SegmentId } from "@/modules/shared-core/lib/types"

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
  version: 1
  savedAt: string
  segment: SegmentId
  activeAssetId: string | null
  assets: WorkspaceAssetRecord[]
  recipes: Recipe[]
  undoDepth: number
  redoDepth: number
  undoStacks?: { past: unknown[]; present: unknown | null; future: unknown[] }
}

const AUTOSAVE_KEY = "omnivision:autosave:v1"

export function validateSnapshot(raw: unknown): WorkspaceSnapshot | null {
  if (!raw || typeof raw !== "object") return null
  const obj = raw as Partial<WorkspaceSnapshot>
  if (obj.format !== "omnivision-workspace" || obj.version !== 1) return null
  if (!obj.segment || !Array.isArray(obj.assets) || !Array.isArray(obj.recipes)) return null
  return obj as WorkspaceSnapshot
}

export function parseWorkspaceFile(text: string): WorkspaceSnapshot {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new Error("Workspace file is not valid JSON.")
  }
  const snapshot = validateSnapshot(parsed)
  if (!snapshot) throw new Error("File is not an OmniVision .omnivision workspace (expected format omnivision-workspace v1).")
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
    version: 1,
    savedAt: new Date().toISOString(),
    segment: base.segment,
    activeAssetId: base.activeAssetId,
    assets: records,
    recipes: base.recipes,
    undoDepth: base.undoDepth,
    redoDepth: base.redoDepth,
    undoStacks: base.undoStacks,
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
    const raw = await get<WorkspaceSnapshot>(AUTOSAVE_KEY)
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
