"use client"

import * as React from "react"
import { FileText, FileUp, FolderCog, Image as ImageIcon, PenLine, ScanText, ShieldCheck } from "lucide-react"
import { Button } from "@/modules/shared-core/components/ui/button"
import { OcrReviewPanel, type OcrReviewSource } from "@/modules/shared-core/components/ocr-review-panel"
import { addAsset, getAsset, showToast, useStudio } from "@/modules/shared-core/state/studio-store"
import { downloadBlob } from "@/modules/shared-core/lib/image-io"
import type { PdfFile } from "@/modules/seg-07-pdf-suite/lib/pdf-engine"
import { OrganizeTools } from "@/modules/seg-07-pdf-suite/components/organize-tools"
import { ConvertTools } from "@/modules/seg-07-pdf-suite/components/convert-tools"
import { EditSignTools } from "@/modules/seg-07-pdf-suite/components/edit-sign-tools"
import { SecurityAiTools } from "@/modules/seg-07-pdf-suite/components/security-ai-tools"
import { cn } from "@/modules/shared-core/lib/utils"
import { IsolatedCanvasViewport } from "@/modules/shared-core/components/isolated-canvas-viewport"
import { SegmentBadge } from "@/modules/shared-core/components/segment-icon"

type TabId = "organize" | "convert" | "edit" | "security" | "ocr"

const TABS: Array<{ id: TabId; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: "organize", label: "Organize", icon: FolderCog },
  { id: "convert", label: "Convert", icon: ImageIcon },
  { id: "edit", label: "Edit & Sign", icon: PenLine },
  { id: "security", label: "Security & AI", icon: ShieldCheck },
  { id: "ocr", label: "OCR Review", icon: ScanText },
]

export interface PdfToolProps {
  file: PdfFile | null
  setFile: (file: PdfFile | null) => void
  emit: (name: string, bytes: Uint8Array, source?: string) => void
}

function bytesToBlob(bytes: Uint8Array, mime: string): Blob {
  const copy = new Uint8Array(bytes.length)
  copy.set(bytes)
  return new Blob([copy.buffer], { type: mime })
}

export function PdfSuitePanel() {
  const activeId = useStudio((s) => s.activeAssetId)
  const tray = useStudio((s) => s.tray)
  const incoming = useStudio((s) => s.incoming)
  const [tab, setTab] = React.useState<TabId>("organize")
  const [file, setFile] = React.useState<PdfFile | null>(null)
  const inputRef = React.useRef<HTMLInputElement | null>(null)
  const activeAsset = tray.find((item) => item.id === activeId) ?? null
  const ocrSource: OcrReviewSource | null = file
    ? {
        kind: "pdf",
        assetId: activeAsset && activeAsset.kind === "pdf" ? activeAsset.id : null,
        fileName: file.name,
        bytes: file.bytes,
      }
    : null

  React.useEffect(() => {
    const asset = getAsset(activeId)
    if (!asset || asset.kind !== "pdf") return
    let alive = true
    asset.blob
      .arrayBuffer()
      .then((buf) => {
        if (alive) setFile({ name: asset.name, bytes: new Uint8Array(buf) })
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [activeId, incoming?.nonce])

  const loadFile = React.useCallback(async (f: File) => {
    if (!f.name.toLowerCase().endsWith(".pdf") && f.type !== "application/pdf") {
      showToast("Select a PDF file.")
      return
    }
    const bytes = new Uint8Array(await f.arrayBuffer())
    setFile({ name: f.name, bytes })
    addAsset({ name: f.name, kind: "pdf", mime: "application/pdf", blob: f, source: "seg-07-pdf-suite" })
  }, [])

  const emit = React.useCallback(
    (name: string, bytes: Uint8Array, source = "seg-07-pdf-suite") => {
      const blob = bytesToBlob(bytes, "application/pdf")
      addAsset({ name, kind: "pdf", mime: "application/pdf", blob, source: source as never })
      setFile({ name, bytes })
      downloadBlob(blob, name)
      showToast(`Saved ${name} and pinned it to the tray.`)
    },
    [],
  )

  const props: PdfToolProps = { file, setFile, emit }

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-border bg-card px-3">
        <SegmentBadge segment="seg-07-pdf-suite" />
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold tracking-tight">PDF &amp; Doc Suite</div>
          <div className="truncate text-[10px] text-muted-foreground">30+ local PDF utilities: organize, convert, edit, sign, redact, compare</div>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <input
            ref={inputRef}
            type="file"
            accept="application/pdf,.pdf"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void loadFile(f)
              e.target.value = ""
            }}
          />
          <Button type="button" size="sm" variant="outline" className="h-7 gap-1.5 text-[11px]" onClick={() => inputRef.current?.click()}>
            <FileUp className="size-3.5" />
            {file ? `Loaded: ${file.name}` : "Load PDF"}
          </Button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        <aside className="flex w-[340px] shrink-0 flex-col gap-3 overflow-y-auto border-r border-border bg-card p-3">
          <div className="grid grid-cols-2 gap-1 rounded-lg border border-border bg-muted/30 p-1">
            {TABS.map((t) => {
              const Icon = t.icon
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={cn(
                    "flex items-center gap-1.5 rounded-md px-2 py-1.5 text-[11px] font-medium transition-colors",
                    tab === t.id ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Icon className="size-3.5" />
                  {t.label}
                </button>
              )
            })}
          </div>

          {!file ? (
            <div className="rounded-lg border border-dashed border-border p-3 text-center text-[11px] text-muted-foreground">
              <FileText className="mx-auto mb-1.5 size-6" />
              Load a PDF from disk, drop one anywhere, or pick a PDF asset from the tray.
            </div>
          ) : (
            <div className="rounded-lg border border-border bg-muted/20 p-2 text-[11px]">
              <div className="truncate font-semibold">{file.name}</div>
              <div className="text-[10px] text-muted-foreground">{(file.bytes.length / 1024).toFixed(1)} KB loaded in memory</div>
            </div>
          )}

          {tab === "organize" ? <OrganizeTools {...props} /> : null}
          {tab === "convert" ? <ConvertTools {...props} /> : null}
          {tab === "edit" ? <EditSignTools {...props} /> : null}
          {tab === "security" ? <SecurityAiTools {...props} /> : null}
          {tab === "ocr" ? (
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border">
              <OcrReviewPanel source={ocrSource} />
            </div>
          ) : null}
        </aside>

        <section className="flex min-w-0 flex-1 flex-col overflow-hidden bg-background">
          {tab === "organize" ? (
            <PreviewPane file={file} title="Page preview" />
          ) : tab === "convert" ? (
            <PreviewPane file={file} title="Source document" />
          ) : tab === "edit" ? (
            <EditPreview file={file} />
          ) : tab === "ocr" ? (
            <PreviewPane file={file} title="OCR review source" />
          ) : (
            <SecurityPreview file={file} />
          )}
        </section>
      </div>
    </div>
  )
}

export function PreviewPane({ file, title }: { file: PdfFile | null; title: string }) {
  const [page, setPage] = React.useState(1)
  const [count, setCount] = React.useState(0)
  const [url, setUrl] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)

  React.useEffect(() => {
    if (!file) return
    let alive = true
    void (async () => {
      try {
        const { PDFDocument } = await import("pdf-lib")
        const doc = await PDFDocument.load(file.bytes, { ignoreEncryption: true })
        if (alive) {
          setPage(1)
          setUrl(null)
          setError(null)
          setCount(doc.getPageCount())
        }
      } catch {
        if (alive) setCount(0)
      }
    })()
    return () => {
      alive = false
    }
  }, [file])

  React.useEffect(() => {
    if (!file) return
    let alive = true
    void (async () => {
      setBusy(true)
      setError(null)
      try {
        const { renderPdfPage } = await import("@/modules/seg-07-pdf-suite/lib/pdf-engine")
        const out = await renderPdfPage(file.bytes, page, 1.3)
        if (alive) setUrl(out.dataUrl)
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : "Render failed")
      } finally {
        if (alive) setBusy(false)
      }
    })()
    return () => {
      alive = false
    }
  }, [file, page])

  if (!file) {
    return (
      <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
        No PDF loaded. Load a document to preview pages.
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex h-10 shrink-0 items-center gap-2 border-b border-border px-3 text-[11px] text-muted-foreground">
        <span className="font-semibold text-foreground">{title}</span>
        <span>
          Page {page} of {count || "?"}
        </span>
        <div className="ml-auto flex items-center gap-1.5">
          <Button type="button" size="sm" variant="outline" className="h-7 text-[11px]" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
            Prev
          </Button>
          <Button type="button" size="sm" variant="outline" className="h-7 text-[11px]" disabled={count > 0 && page >= count} onClick={() => setPage((p) => p + 1)}>
            Next
          </Button>
        </div>
      </div>
      {error ? (
        <div className="min-h-0 flex-1 p-4">
          <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">{error}</div>
        </div>
      ) : busy && !url ? (
        <div className="min-h-0 flex-1 p-4 text-xs text-muted-foreground">Rendering page...</div>
      ) : url ? (
        <IsolatedCanvasViewport resetKey={`${file.name}-${page}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={url} alt={`Page ${page}`} className="block max-w-none rounded-xl border border-border bg-card shadow-xs" draggable={false} />
        </IsolatedCanvasViewport>
      ) : (
        <div className="flex min-h-0 flex-1 items-center justify-center text-xs text-muted-foreground">Rendering page...</div>
      )}
    </div>
  )
}

function EditPreview({ file }: { file: PdfFile | null }) {
  return <PreviewPane file={file} title="Edit & sign preview" />
}

function SecurityPreview({ file }: { file: PdfFile | null }) {
  return <PreviewPane file={file} title="Security & AI preview" />
}

export { bytesToBlob }
