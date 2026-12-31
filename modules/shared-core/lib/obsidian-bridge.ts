import { COMPUTE_BASE, computePost } from "@/modules/shared-core/lib/compute-bridge"
import type { PipelineAsset } from "@/modules/shared-core/lib/types"

export interface VaultConfig {
  configured: boolean
  vault_dir: string
  source: string
  notes_dir_exists: boolean
  candidates: string[]
}

export interface ObsidianWriteResult {
  ok: boolean
  vault: string
  vault_source: string
  note_path: string
  note_title: string
  attachments: Array<{ name: string; path: string }>
  uri: string
}

export async function getVaultConfig(): Promise<VaultConfig | null> {
  try {
    const res = await fetch(`${COMPUTE_BASE}/api/obsidian/config`, { signal: AbortSignal.timeout(6000) })
    if (!res.ok) return null
    return (await res.json()) as VaultConfig
  } catch {
    return null
  }
}

export async function setVaultConfig(vaultDir: string): Promise<{ ok: boolean; config?: VaultConfig; error?: string }> {
  const res = await computePost<VaultConfig>("/api/obsidian/config", { vault_dir: vaultDir })
  if (!res.ok) return { ok: false, error: res.error }
  return { ok: true, config: res.data }
}

export async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ""
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}

export interface SaveNoteInput {
  title: string
  markdown: string
  folder?: string
  tags?: string[]
  attachments?: Array<{ filename: string; blob: Blob }>
}

export async function saveNoteToVault(input: SaveNoteInput): Promise<{ ok: true; result: ObsidianWriteResult } | { ok: false; error: string }> {
  const attachments: Array<{ filename: string; data_b64: string }> = []
  for (const item of input.attachments ?? []) {
    attachments.push({ filename: item.filename, data_b64: await blobToBase64(item.blob) })
  }
  const res = await computePost<ObsidianWriteResult>("/api/obsidian/notes", {
    title: input.title,
    markdown: input.markdown,
    folder: input.folder ?? "OmniVision",
    tags: input.tags ?? ["omnivision"],
    attachments,
  })
  if (!res.ok) return { ok: false, error: res.error }
  return { ok: true, result: res.data }
}

export function openObsidianUri(uri: string): void {
  window.open(uri, "_blank", "noopener,noreferrer")
}

function extensionFor(asset: PipelineAsset): string {
  const fromName = asset.name.includes(".") ? asset.name.slice(asset.name.lastIndexOf(".")) : ""
  if (fromName) return fromName
  if (asset.kind === "pdf") return ".pdf"
  if (asset.kind === "image") return ".png"
  if (asset.kind === "text") return ".txt"
  return ".bin"
}

/** Save the active tray asset (image, PDF or text) as an Obsidian note plus attachment. */
export async function saveAssetToObsidian(asset: PipelineAsset, title?: string): Promise<{ ok: true; result: ObsidianWriteResult } | { ok: false; error: string }> {
  const noteTitle = (title ?? asset.name.replace(/\.[^.]+$/, "")).trim() || "OmniVision Capture"
  const lines: string[] = []
  lines.push(`Source segment: ${asset.source}`)
  lines.push(`Original file: ${asset.name}`)
  lines.push(`Kind: ${asset.kind}`)
  if (asset.text?.trim()) {
    lines.push("", "```text", asset.text.trim().slice(0, 6000), "```")
  }
  if (asset.kind === "image" || asset.kind === "pdf") {
    lines.push("", "Asset attached below.")
  }
  return saveNoteToVault({
    title: noteTitle,
    markdown: lines.join("\n"),
    attachments: [{ filename: `${asset.name.replace(/\.[^.]+$/, "")}${extensionFor(asset)}`, blob: asset.blob }],
  })
}
