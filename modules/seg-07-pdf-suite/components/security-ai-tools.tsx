"use client"

import * as React from "react"
import { Button } from "@/modules/shared-core/components/ui/button"
import { Input } from "@/modules/shared-core/components/ui/input"
import { COMPUTE_BASE } from "@/modules/shared-core/lib/compute-bridge"
import { downloadBlob } from "@/modules/shared-core/lib/image-io"
import { saveNoteToVault, openObsidianUri } from "@/modules/shared-core/lib/obsidian-bridge"
import { showToast } from "@/modules/shared-core/state/studio-store"
import type { PdfToolProps } from "@/modules/seg-07-pdf-suite/components/pdf-suite-panel"
import { VaultQa } from "@/modules/seg-07-pdf-suite/components/vault-qa"
import type { PdfFile } from "@/modules/seg-07-pdf-suite/lib/pdf-engine"
import { renderPdfPage } from "@/modules/seg-07-pdf-suite/lib/pdf-engine"

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-border bg-muted/20 p-2">
      <div className="mb-1.5 text-[11px] font-semibold">{title}</div>
      {children}
    </div>
  )
}

function bytesToB64(bytes: Uint8Array): string {
  let binary = ""
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}

function b64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
  return out
}

export function SecurityAiTools({ file, emit }: PdfToolProps) {
  const [password, setPassword] = React.useState("")
  const [busy, setBusy] = React.useState<string | null>(null)
  const [summary, setSummary] = React.useState<string | null>(null)
  const [translText, setTranslText] = React.useState<string | null>(null)
  const [target, setTarget] = React.useState("en")
  const [otherFile, setOtherFile] = React.useState<PdfFile | null>(null)
  const [leftUrl, setLeftUrl] = React.useState<string | null>(null)
  const [rightUrl, setRightUrl] = React.useState<string | null>(null)
  const [diffOpacity, setDiffOpacity] = React.useState(50)
  const [diffPage, setDiffPage] = React.useState(1)
  const otherRef = React.useRef<HTMLInputElement | null>(null)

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

  const callPdf = async (path: string, extra?: Record<string, unknown>) => {
    if (!file) return null
    const res = await fetch(`http://127.0.0.1:23005/api/pdf${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pdf_b64: bytesToB64(file.bytes), params: extra ?? {} }),
    })
    if (!res.ok) {
      let detail = `HTTP ${res.status}`
      try {
        const json = (await res.json()) as { detail?: string }
        if (json.detail) detail = json.detail
      } catch {
        // keep
      }
      showToast(detail)
      return null
    }
    return res
  }

  const callPdfJson = async <T,>(path: string, extra?: Record<string, unknown>) => {
    const res = await callPdf(path, extra)
    if (!res) return null
    return (await res.json()) as T
  }

  const protect = async () => {
    if (!file || !password) return
    await run("protect", async () => {
      const res = await callPdf("/protect", { password })
      if (!res) return
      const bytes = new Uint8Array(await res.arrayBuffer())
      emit(file.name.replace(/\.pdf$/i, "-protected.pdf"), bytes)
    })
  }

  const unlock = async () => {
    if (!file) return
    await run("unlock", async () => {
      const res = await callPdf("/unlock", { password })
      if (!res) return
      const bytes = new Uint8Array(await res.arrayBuffer())
      emit(file.name.replace(/\.pdf$/i, "-unlocked.pdf"), bytes)
    })
  }

  const ocrPdf = async () => {
    if (!file) return
    await run("ocr", async () => {
      const form = new FormData()
      form.append("file", new Blob([new Uint8Array(file.bytes)], { type: "application/pdf" }), file.name || "input.pdf")
      const res = await fetch("http://127.0.0.1:23005/api/pdf/ocr-layer", { method: "POST", body: form })
      if (!res.ok) {
        showToast(`OCR layer failed with HTTP ${res.status}`)
        return
      }
      const header = res.headers.get("X-OCR-TEXT")
      if (header) {
        try {
          const json = atob(header)
          setSummary(`Searchable layer extracted for ${res.headers.get("Content-Disposition") ? "all pages" : "pages"}.\n\n${json.slice(0, 600)}`)
        } catch {
          setSummary("OCR layer completed and returned a searchable PDF.")
        }
      } else {
        setSummary("OCR layer completed and returned a searchable PDF.")
      }
      const bytes = new Uint8Array(await res.arrayBuffer())
      emit(file.name.replace(/\.pdf$/i, "-ocr.pdf"), bytes)
      showToast("OCR layer processed.")
    })
  }

  const summarize = async () => {
    if (!file) return
    await run("summarize", async () => {
      const data = await callPdfJson<{ summary?: string; chars?: number }>("/summarize")
      if (!data) return
      setSummary(data.summary ?? "")
    })
  }

  const translate = async () => {
    if (!file) return
    await run("translate", async () => {
      const data = await callPdfJson<{ text?: string; note?: string }>("/translate", { target })
      if (!data) return
      setTranslText(data.text ?? "")
      if (data.note) showToast(data.note)
    })
  }

  const stripMetadata = async () => {
    if (!file) return
    await run("strip metadata", async () => {
      const res = await fetch(`${COMPUTE_BASE}/api/privacy/strip-metadata`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename: file.name, file_b64: bytesToB64(file.bytes) }),
      })
      if (!res.ok) {
        showToast(`Strip metadata failed with HTTP ${res.status}`)
        return
      }
      const data = (await res.json()) as { filename: string; removed: string[]; file_b64: string }
      emit(data.filename, b64ToBytes(data.file_b64))
      showToast(`Stripped: ${(data.removed ?? []).join(", ") || "metadata cleared"}.`)
    })
  }

  const saveToObsidian = async () => {
    if (!file) return
    await run("save to obsidian", async () => {
      const bytes = new Uint8Array(file.bytes)
      const note = await saveNoteToVault({
        title: file.name.replace(/\.pdf$/i, ""),
        markdown: `PDF imported from PDF Suite (${(bytes.length / 1024).toFixed(1)} KB).`,
        attachments: [{ filename: file.name, blob: new Blob([bytes], { type: "application/pdf" }) }],
      })
      if (!note.ok) {
        showToast(note.error)
        return
      }
      showToast(`Saved to vault: ${note.result.note_path}`)
      openObsidianUri(note.result.uri)
    })
  }

  const renderCompare = React.useCallback(async () => {
    if (!file || !otherFile) return
    try {
      const [a, b] = await Promise.all([renderPdfPage(file.bytes, diffPage, 1.0), renderPdfPage(otherFile.bytes, diffPage, 1.0)])
      setLeftUrl(a.dataUrl)
      setRightUrl(b.dataUrl)
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Compare render failed")
    }
  }, [file, otherFile, diffPage])

  React.useEffect(() => {
    const id = window.setTimeout(() => void renderCompare(), 0)
    return () => window.clearTimeout(id)
  }, [renderCompare])

  return (
    <div className="space-y-2">
      <Section title="Protect PDF (password encrypt)">
        <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" className="h-8 text-xs" />
        <Button type="button" size="sm" className="mt-1.5 h-7 text-[11px]" disabled={!file || !password || !!busy} onClick={() => void protect()}>
          Protect
        </Button>
      </Section>

      <Section title="Unlock PDF (remove password)">
        <Button type="button" size="sm" className="h-7 text-[11px]" disabled={!file || !!busy} onClick={() => void unlock()}>
          Unlock with password above
        </Button>
      </Section>

      <Section title="OCR PDF (searchable text layer)">
        <Button type="button" size="sm" className="h-7 text-[11px]" disabled={!file || !!busy} onClick={() => void ocrPdf()}>
          Run OCR layer
        </Button>
      </Section>

      <Section title="Compare PDF (side-by-side + onion-skin)">
        <input
          ref={otherRef}
          type="file"
          accept="application/pdf"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0]
            e.target.value = ""
            if (f) setOtherFile({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })
          }}
        />
        <div className="flex items-center gap-1.5">
          <Button type="button" size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => otherRef.current?.click()}>
            {otherFile ? `B: ${otherFile.name}` : "Load second PDF"}
          </Button>
          <Input
            type="number"
            min={1}
            value={diffPage}
            onChange={(e) => setDiffPage(Math.max(1, Number(e.target.value) || 1))}
            className="h-8 w-16 text-xs"
            aria-label="Compare page"
          />
        </div>
        <div className="mt-1.5 flex items-center gap-2">
          <span className="text-[10px] text-muted-foreground">Onion skin</span>
          <input type="range" min={0} max={100} value={diffOpacity} onChange={(e) => setDiffOpacity(Number(e.target.value))} className="flex-1 accent-primary" />
          <span className="font-mono text-[10px]">{diffOpacity}%</span>
        </div>
        {leftUrl && rightUrl ? (
          <div className="relative mt-2 overflow-hidden rounded-lg border border-border bg-background">
            <div className="grid grid-cols-2 gap-px">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={leftUrl} alt="Document A" className="w-full" />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={rightUrl} alt="Document B" className="w-full" />
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={rightUrl}
              alt="Onion-skin overlay"
              className="pointer-events-none absolute inset-0 h-full w-full object-contain"
              style={{ opacity: diffOpacity / 100 }}
            />
          </div>
        ) : (
          <div className="mt-1.5 text-[10px] text-muted-foreground">Load two PDFs to compare page by page.</div>
        )}
      </Section>

      <Section title="Privacy scrubber (strip metadata)">
        <Button type="button" size="sm" variant="outline" className="h-7 text-[11px]" disabled={!file || !!busy} onClick={() => void stripMetadata()}>
          Strip Metadata
        </Button>
        <p className="mt-1.5 text-[10px] text-muted-foreground">
          Removes Author, Creator, Producer, timestamps, XMP, attachments and scripts. Emits a clean copy.
        </p>
      </Section>

      <Section title="Obsidian Vault Bridge">
        <Button type="button" size="sm" variant="outline" className="h-7 text-[11px]" disabled={!file || !!busy} onClick={() => void saveToObsidian()}>
          Save to Obsidian
        </Button>
        <p className="mt-1.5 text-[10px] text-muted-foreground">
          Writes a Markdown note with YAML frontmatter and files the PDF under vault attachments. Existing notes are never overwritten.
        </p>
      </Section>

      <VaultQa file={file} />

      <Section title="AI Summarizer (extractive)">
        <Button type="button" size="sm" className="h-7 text-[11px]" disabled={!file || !!busy} onClick={() => void summarize()}>
          Summarize
        </Button>
        {summary ? (
          <pre className="mt-1.5 max-h-32 overflow-auto whitespace-pre-wrap rounded-md border border-border bg-background p-1.5 text-[10px]">{summary}</pre>
        ) : null}
      </Section>

      <Section title="Translate PDF (offline mapping)">
        <div className="flex items-center gap-1.5">
          <Input value={target} onChange={(e) => setTarget(e.target.value)} className="h-8 w-16 text-xs" aria-label="Target language" />
          <Button type="button" size="sm" className="h-7 text-[11px]" disabled={!file || !!busy} onClick={() => void translate()}>
            Extract &amp; translate
          </Button>
        </div>
        {translText ? (
          <>
            <pre className="mt-1.5 max-h-32 overflow-auto whitespace-pre-wrap rounded-md border border-border bg-background p-1.5 text-[10px]">{translText}</pre>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="mt-1.5 h-7 text-[11px]"
              onClick={() => downloadBlob(new Blob([translText], { type: "text/plain" }), `${file?.name.replace(/\.pdf$/i, "") ?? "document"}.${target}.txt`)}
            >
              Download text
            </Button>
          </>
        ) : null}
      </Section>
    </div>
  )
}
