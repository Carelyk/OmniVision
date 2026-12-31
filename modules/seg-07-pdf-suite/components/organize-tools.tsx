"use client"

import * as React from "react"
import { Button } from "@/modules/shared-core/components/ui/button"
import { Input } from "@/modules/shared-core/components/ui/input"
import { showToast } from "@/modules/shared-core/state/studio-store"
import type { PdfToolProps } from "@/modules/seg-07-pdf-suite/components/pdf-suite-panel"
import { cropMargins, mergePdfs, organizePages, rotatePdf, splitPdf, type PdfFile } from "@/modules/seg-07-pdf-suite/lib/pdf-engine"
import { workerMerge, workerOrganize, workerRotate, workerSplit } from "@/modules/shared-core/lib/pdf-worker-bridge"

function Collapsible({ title, children }: { title: string; children: React.ReactNode }) {
  const [open, setOpen] = React.useState(false)
  return (
    <div className="rounded-lg border border-border bg-muted/20">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-2 py-1.5 text-[11px] font-semibold text-foreground"
      >
        {title}
        <span className="text-muted-foreground">{open ? "−" : "+"}</span>
      </button>
      {open ? <div className="space-y-2 px-2 pb-2">{children}</div> : null}
    </div>
  )
}

export function OrganizeTools({ file, emit }: PdfToolProps) {
  const [mergeList, setMergeList] = React.useState<PdfFile[]>([])
  const [ranges, setRanges] = React.useState("")
  const [keepIndices, setKeepIndices] = React.useState("")
  const [angle, setAngle] = React.useState(90)
  const [pageIndex, setPageIndex] = React.useState(0)
  const [crop, setCrop] = React.useState({ left: 20, bottom: 20, right: 20, top: 20 })
  const [busy, setBusy] = React.useState<string | null>(null)
  const mergeRef = React.useRef<HTMLInputElement | null>(null)

  const run = async (label: string, task: () => Promise<void>) => {
    setBusy(label)
    try {
      await task()
    } catch (error) {
      showToast(error instanceof Error ? error.message : `${label} failed`)
    } finally {
      setBusy(null)
    }
  }

  const mergeAll = async () => {
    const all = [...mergeList, ...(file ? [file] : [])]
    if (all.length < 2) {
      showToast("Add at least two PDFs to merge.")
      return
    }
    await run("merge", async () => {
      const fromWorker = await workerMerge(all)
      const bytes = fromWorker ?? (await mergePdfs(all))
      emit("merged.pdf", bytes)
    })
  }

  const split = async () => {
    if (!file) return
    await run("split", async () => {
      const fromWorker = await workerSplit(file.bytes, ranges)
      const parts = fromWorker ?? (await splitPdf(file, ranges))
      if (!parts.length) {
        showToast("No pages matched the range.")
        return
      }
      for (const part of parts) emit(part.name, part.bytes)
    })
  }

  const organize = async () => {
    if (!file) return
    await run("organize", async () => {
      const parsed = keepIndices
        .split(",")
        .map((v) => parseInt(v.trim(), 10))
        .filter((v) => Number.isFinite(v))
        .map((v) => v - 1)
      const indices = parsed.length ? parsed : Array.from({ length: 1000 }, (_, i) => i)
      const fromWorker = await workerOrganize(file.bytes, indices)
      const bytes = fromWorker ?? (await organizePages(file, indices, []))
      emit("organized.pdf", bytes)
    })
  }

  const rotate = async () => {
    if (!file) return
    await run("rotate", async () => {
      const fromWorker = await workerRotate(file.bytes, angle, pageIndex)
      const bytes = fromWorker ?? (await rotatePdf(file, angle, pageIndex))
      emit("rotated.pdf", bytes)
    })
  }

  const applyCrop = async () => {
    if (!file) return
    await run("crop", async () => {
      const bytes = await cropMargins(file, crop)
      emit("cropped.pdf", bytes)
    })
  }

  return (
    <div className="space-y-2">
      <Collapsible title="Merge PDF (reorder list)">
        <input
          ref={mergeRef}
          type="file"
          accept="application/pdf"
          multiple
          className="hidden"
          onChange={async (e) => {
            const files = Array.from(e.target.files ?? [])
            e.target.value = ""
            const loaded: PdfFile[] = []
            for (const f of files) loaded.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })
            setMergeList((prev) => [...prev, ...loaded])
          }}
        />
        <div className="space-y-1">
          {mergeList.map((f, i) => (
            <div key={`${f.name}-${i}`} className="flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-[10px]">
              <span className="truncate">{i + 1}. {f.name}</span>
              <button
                type="button"
                className="ml-auto text-muted-foreground"
                onClick={() => setMergeList((prev) => prev.filter((_, idx) => idx !== i))}
                aria-label="Remove"
              >
                ×
              </button>
            </div>
          ))}
        </div>
        <div className="flex gap-1.5">
          <Button type="button" size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => mergeRef.current?.click()}>
            Add PDFs
          </Button>
          <Button type="button" size="sm" className="h-7 text-[11px]" disabled={!file && mergeList.length < 2} onClick={() => void mergeAll()}>
            Merge
          </Button>
        </div>
      </Collapsible>

      <Collapsible title="Split PDF (by range)">
        <Input value={ranges} onChange={(e) => setRanges(e.target.value)} placeholder="1-3, 4-6 or 2,5" className="h-8 text-xs" />
        <Button type="button" size="sm" className="h-7 text-[11px]" disabled={!file || !!busy} onClick={() => void split()}>
          Split
        </Button>
      </Collapsible>

      <Collapsible title="Organize Pages (keep indices)">
        <Input value={keepIndices} onChange={(e) => setKeepIndices(e.target.value)} placeholder="1, 3, 5 (1-based order)" className="h-8 text-xs" />
        <Button type="button" size="sm" className="h-7 text-[11px]" disabled={!file || !!busy} onClick={() => void organize()}>
          Organize
        </Button>
      </Collapsible>

      <Collapsible title="Rotate PDF">
        <div className="flex items-center gap-2">
          <Input type="number" value={angle} onChange={(e) => setAngle(Number(e.target.value) || 0)} className="h-8 w-20 text-xs" />
          <span className="text-[10px] text-muted-foreground">deg</span>
          <Input type="number" value={pageIndex} onChange={(e) => setPageIndex(Math.max(0, Number(e.target.value) || 0))} className="h-8 w-20 text-xs" />
          <span className="text-[10px] text-muted-foreground">page (0 = all)</span>
        </div>
        <Button type="button" size="sm" className="h-7 text-[11px]" disabled={!file || !!busy} onClick={() => void rotate()}>
          Rotate
        </Button>
      </Collapsible>

      <Collapsible title="Crop Margin PDF">
        <div className="grid grid-cols-4 gap-1">
          {(["left", "bottom", "right", "top"] as const).map((side) => (
            <label key={side} className="space-y-0.5">
              <span className="block text-[10px] text-muted-foreground">{side}</span>
              <Input
                type="number"
                value={crop[side]}
                onChange={(e) => setCrop((prev) => ({ ...prev, [side]: Number(e.target.value) || 0 }))}
                className="h-8 text-xs"
              />
            </label>
          ))}
        </div>
        <Button type="button" size="sm" className="h-7 text-[11px]" disabled={!file || !!busy} onClick={() => void applyCrop()}>
          Crop margins
        </Button>
      </Collapsible>
    </div>
  )
}
