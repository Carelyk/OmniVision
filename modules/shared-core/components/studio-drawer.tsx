"use client"

import * as React from "react"
import { Download, FileArchive, HardDrive, ListChecks, Play, Trash2, X } from "lucide-react"
import JSZip from "jszip"
import { Button } from "@/modules/shared-core/components/ui/button"
import { Input } from "@/modules/shared-core/components/ui/input"
import { deleteRecipe, openDrawer, showToast, useStudio } from "@/modules/shared-core/state/studio-store"
import { applyVisionOp } from "@/modules/shared-core/lib/vision-ops"
import { blobToImageData, imageDataToBlob, downloadBlob } from "@/modules/shared-core/lib/image-io"
import { buildAssetPack } from "@/modules/shared-core/lib/asset-pack"
import { getVaultConfig, openObsidianUri, saveAssetToObsidian, setVaultConfig, type VaultConfig } from "@/modules/shared-core/lib/obsidian-bridge"
import { cn } from "@/modules/shared-core/lib/utils"

interface QueueRow {
  id: string
  name: string
  status: "queued" | "running" | "done" | "failed"
  detail: string
}

function pngBytes(blob: Blob): Promise<Uint8Array> {
  return blob.arrayBuffer().then((buf) => new Uint8Array(buf))
}

export function StudioDrawer() {
  const drawer = useStudio((s) => s.drawer)
  const recipes = useStudio((s) => s.recipes)
  const activeId = useStudio((s) => s.activeAssetId)
  const tray = useStudio((s) => s.tray)
  const [recipeId, setRecipeId] = React.useState("")
  const [rows, setRows] = React.useState<QueueRow[]>([])
  const [busy, setBusy] = React.useState(false)
  const [title, setTitle] = React.useState("OmniVision")
  const [accent, setAccent] = React.useState("#8B5CF6")
  const [background, setBackground] = React.useState("#09090B")
  const [packEntries, setPackEntries] = React.useState<string[]>([])
  const [vault, setVault] = React.useState<VaultConfig | null>(null)
  const [vaultInput, setVaultInput] = React.useState("")
  const [vaultBusy, setVaultBusy] = React.useState(false)
  const [vaultLast, setVaultLast] = React.useState<string | null>(null)

  React.useEffect(() => {
    if (drawer !== "vault") return
    let alive = true
    void getVaultConfig().then((config) => {
      if (!alive || !config) return
      setVault(config)
      setVaultInput(config.vault_dir)
    })
    return () => {
      alive = false
    }
  }, [drawer])

  const saveVaultConfig = async () => {
    if (!vaultInput.trim()) return
    setVaultBusy(true)
    try {
      const res = await setVaultConfig(vaultInput.trim())
      if (!res.ok) {
        showToast(res.error ?? "Could not set vault directory")
        return
      }
      setVault(res.config ?? null)
      showToast("Obsidian vault directory saved.")
    } finally {
      setVaultBusy(false)
    }
  }

  const saveActiveToVault = async () => {
    const asset = tray.find((a) => a.id === activeId)
    if (!asset) {
      showToast("Select a tray asset to save.")
      return
    }
    setVaultBusy(true)
    try {
      const note = await saveAssetToObsidian(asset)
      if (!note.ok) {
        showToast(note.error)
        return
      }
      setVaultLast(note.result.note_path)
      showToast(`Saved to vault: ${note.result.note_path}`)
      openObsidianUri(note.result.uri)
    } finally {
      setVaultBusy(false)
    }
  }

  React.useEffect(() => {
    if (drawer !== "recipes") return
    const id = window.setTimeout(() => {
      setRows(
        tray
          .filter((a) => a.kind === "image")
          .map((a) => ({ id: a.id, name: a.name, status: "queued" as const, detail: "queued" })),
      )
    }, 0)
    return () => window.clearTimeout(id)
  }, [drawer, tray])

  const runBatch = async () => {
    const recipe = recipes.find((r) => r.id === recipeId)
    if (!recipe || recipe.steps.length === 0) {
      showToast("Save a recipe with at least one step first.")
      return
    }
    const targets = tray.filter((a) => a.kind === "image")
    if (targets.length === 0) {
      showToast("Add images to the tray to batch process.")
      return
    }
    setBusy(true)
    const zip = new JSZip()
    const next: QueueRow[] = []
    for (const asset of targets) {
      try {
        const img = await blobToImageData(asset.blob)
        let current: { width: number; height: number; data: Uint8ClampedArray } = { width: img.width, height: img.height, data: new Uint8ClampedArray(img.data) }
        for (const step of recipe.steps) {
          const out = applyVisionOp(current, step.op, step.params)
          if (out.applied) current = out.image
        }
        const blob = await imageDataToBlob(current)
        const base = asset.name.replace(/\.[^.]+$/, "")
        zip.file(`${base}-${recipe.name.replace(/\s+/g, "-").toLowerCase()}.png`, await pngBytes(blob))
        next.push({ id: asset.id, name: asset.name, status: "done", detail: "processed" })
      } catch (error) {
        next.push({ id: asset.id, name: asset.name, status: "failed", detail: error instanceof Error ? error.message : "failed" })
      }
      setRows([...next, ...targets.slice(next.length).map((a) => ({ id: a.id, name: a.name, status: "queued" as const, detail: "queued" }))])
    }
    downloadBlob(await zip.generateAsync({ type: "blob" }), `${recipe.name.replace(/\s+/g, "-").toLowerCase()}-batch.zip`)
    setRows(next)
    setBusy(false)
    showToast(`Batch finished: ${next.filter((r) => r.status === "done").length} of ${next.length} files.`)
  }

  const runPack = async () => {
    setBusy(true)
    try {
      const asset = tray.find((a) => a.id === activeId && a.kind === "image")
      let source: ImageData | null = null
      if (asset) {
        const img = await blobToImageData(asset.blob)
        source = new ImageData(new Uint8ClampedArray(img.data), img.width, img.height)
      }
      const { blob, entries } = await buildAssetPack({ title: title.trim() || "OmniVision", accent, background, source })
      downloadBlob(blob, `${(title.trim() || "omnivision").replace(/\s+/g, "-").toLowerCase()}-asset-pack.zip`)
      setPackEntries(entries)
      showToast("Asset pack ZIP generated.")
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Asset pack failed")
    } finally {
      setBusy(false)
    }
  }

  if (!drawer) return null

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-background/60 backdrop-blur-xs" onClick={() => openDrawer(null)}>
      <aside
        className="flex h-full w-[min(420px,100vw)] flex-col border-l border-border bg-card shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-border px-3 py-2">
          {drawer === "recipes" ? <ListChecks className="size-4" /> : drawer === "vault" ? <HardDrive className="size-4" /> : <FileArchive className="size-4" />}
          <span className="text-sm font-semibold">
            {drawer === "recipes" ? "Recipe Macros & Batch Queue" : drawer === "vault" ? "Obsidian Vault Bridge" : "Instant Asset Pack"}
          </span>
          <Button type="button" size="icon-sm" variant="ghost" className="ml-auto" onClick={() => openDrawer(null)} aria-label="Close drawer">
            <X className="size-4" />
          </Button>
        </div>

        {drawer === "recipes" ? (
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
            <div>
              <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Saved recipes ({recipes.length})</div>
              {recipes.length === 0 ? (
                <div className="rounded-lg border border-dashed border-border p-3 text-[11px] text-muted-foreground">
                  No recipes yet. Apply operations in a segment workbench and save the pipeline as a recipe.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {recipes.map((r) => (
                    <div
                      key={r.id}
                      className={cn(
                        "flex items-center gap-2 rounded-lg border px-2 py-1.5 text-[11px]",
                        recipeId === r.id ? "border-primary bg-primary/10" : "border-border bg-muted/20",
                      )}
                    >
                      <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setRecipeId(r.id)}>
                        <div className="truncate font-semibold">{r.name}</div>
                        <div className="truncate text-[10px] text-muted-foreground">
                          {r.steps.map((s) => s.op).join(" / ")}
                        </div>
                      </button>
                      <Button type="button" size="icon-sm" variant="ghost" onClick={() => deleteRecipe(r.id)} aria-label="Delete recipe">
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-lg border border-border bg-muted/20 p-2">
              <div className="mb-1.5 flex items-center justify-between text-[11px]">
                <span className="font-semibold">Batch queue (tray images)</span>
                <span className="text-muted-foreground">{rows.length} file(s)</span>
              </div>
              <div className="max-h-48 space-y-1 overflow-y-auto">
                {rows.map((row) => (
                  <div key={row.id} className="flex items-center gap-2 rounded-md border border-border bg-background px-2 py-1 text-[10px]">
                    <span className="truncate">{row.name}</span>
                    <span
                      className={cn(
                        "ml-auto shrink-0 uppercase",
                        row.status === "done" ? "text-primary" : row.status === "failed" ? "text-destructive" : "text-muted-foreground",
                      )}
                    >
                      {row.status}
                    </span>
                  </div>
                ))}
                {rows.length === 0 ? <div className="text-[10px] text-muted-foreground">Pin images to the tray to populate the queue.</div> : null}
              </div>
              <Button type="button" size="sm" className="mt-2 h-7 gap-1.5 text-[11px]" disabled={!recipeId || busy} onClick={() => void runBatch()}>
                <Play className="size-3.5" />
                Run batch &amp; export ZIP
              </Button>
            </div>
          </div>
        ) : drawer === "vault" ? (
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
            <div className="rounded-lg border border-border bg-muted/20 p-2 text-[11px]">
              <div className="font-semibold">Detected vault</div>
              <div className="mt-1 break-all font-mono text-[10px] text-muted-foreground">{vault?.vault_dir || "No vault found yet."}</div>
              <div className="mt-1 text-[10px] text-muted-foreground">Source: {vault?.source ?? "unknown"}</div>
            </div>
            <label className="block space-y-1">
              <span className="text-[11px] text-muted-foreground">Vault directory</span>
              <Input value={vaultInput} onChange={(e) => setVaultInput(e.target.value)} className="h-8 text-xs" placeholder="C:\\Users\\User\\Documents\\Obsidian Vault" />
            </label>
            <Button type="button" size="sm" variant="outline" className="h-7 text-[11px]" disabled={vaultBusy || !vaultInput.trim()} onClick={() => void saveVaultConfig()}>
              {vaultBusy ? "Saving..." : "Set vault directory"}
            </Button>
            <div className="rounded-lg border border-border bg-muted/20 p-2 text-[11px]">
              <div className="mb-1 font-semibold">Save active tray asset</div>
              <Button type="button" size="sm" className="h-7 text-[11px]" disabled={vaultBusy || !activeId} onClick={() => void saveActiveToVault()}>
                Save to Obsidian
              </Button>
              {vaultLast ? <div className="mt-1.5 break-all font-mono text-[10px] text-muted-foreground">{vaultLast}</div> : null}
            </div>
            <p className="text-[10px] text-muted-foreground">
              Notes are written with YAML frontmatter into <code className="font-mono">OmniVision/</code> and assets into <code className="font-mono">attachments/</code>. Existing notes are never overwritten.
            </p>
          </div>
        ) : (
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
            <p className="text-[11px] text-muted-foreground">
              Generates icon.svg, favicon.ico, apple-touch-icon.png, og-image.png, icon-192/512, preview WebP/AVIF and manifest.json from the brand colors below.
            </p>
            <label className="block space-y-1">
              <span className="text-[11px] text-muted-foreground">App title</span>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} className="h-8 text-xs" />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="text-[11px] text-muted-foreground">Accent color</span>
                <Input type="color" value={accent} onChange={(e) => setAccent(e.target.value)} className="h-8 p-1" />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-muted-foreground">Background color</span>
                <Input type="color" value={background} onChange={(e) => setBackground(e.target.value)} className="h-8 p-1" />
              </label>
            </div>
            <div className="flex items-center gap-1.5">
              <Button type="button" size="sm" className="h-7 gap-1.5 text-[11px]" disabled={busy} onClick={() => void runPack()}>
                <Download className="size-3.5" />
                Generate asset pack ZIP
              </Button>
            </div>
            {packEntries.length ? (
              <div className="rounded-lg border border-border bg-muted/20 p-2">
                <div className="mb-1 text-[11px] font-semibold">Generated entries</div>
                <ul className="space-y-0.5 font-mono text-[10px] text-muted-foreground">
                  {packEntries.map((entry) => (
                    <li key={entry}>{entry}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        )}
      </aside>
    </div>
  )
}
