"use client"

import * as React from "react"
import { Button } from "@/modules/shared-core/components/ui/button"
import { Input } from "@/modules/shared-core/components/ui/input"
import { downloadBlob } from "@/modules/shared-core/lib/image-io"
import { showToast } from "@/modules/shared-core/state/studio-store"
import type { PdfToolProps } from "@/modules/seg-07-pdf-suite/components/pdf-suite-panel"
import { imageToPdf, renderPdfPage, zipFiles } from "@/modules/seg-07-pdf-suite/lib/pdf-engine"

export function ConvertTools({ file, emit }: PdfToolProps) {
  const [busy, setBusy] = React.useState<string | null>(null)
  const [images, setImages] = React.useState<Array<{ name: string; bytes: Uint8Array; mime: string }>>([])
  const [scale, setScale] = React.useState(1.5)
  const [html, setHtml] = React.useState("")
  const [url, setUrl] = React.useState("")
  const [office, setOffice] = React.useState<{ name: string; bytes: Uint8Array } | null>(null)
  const imgRef = React.useRef<HTMLInputElement | null>(null)
  const officeRef = React.useRef<HTMLInputElement | null>(null)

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

  const pdfToImages = async () => {
    if (!file) return
    await run("to-image", async () => {
      const { PDFDocument } = await import("pdf-lib")
      const doc = await PDFDocument.load(file.bytes, { ignoreEncryption: true })
      const total = doc.getPageCount()
      const entries: Array<{ name: string; bytes: Uint8Array }> = []
      const base = file.name.replace(/\.pdf$/i, "")
      for (let p = 1; p <= total; p++) {
        const rendered = await renderPdfPage(file.bytes, p, scale)
        const binary = atob(rendered.dataUrl.split(",", 2)[1] ?? "")
        const bytes = new Uint8Array(binary.length)
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
        entries.push({ name: `${base}-page-${String(p).padStart(2, "0")}.png`, bytes })
      }
      if (!entries.length) {
        showToast("No pages rendered.")
        return
      }
      const single = entries.length === 1
      if (single) {
        downloadBlob(new Blob([new Uint8Array(entries[0].bytes)], { type: "image/png" }), entries[0].name)
      } else {
        downloadBlob(await zipFiles(entries), `${base}-png.zip`)
      }
      showToast(`Rendered ${entries.length} page(s) as PNG.`)
    })
  }

  const imagesToPdf = async () => {
    if (!images.length) {
      showToast("Add images first.")
      return
    }
    await run("to-pdf", async () => {
      const bytes = await imageToPdf(images)
      emit("images.pdf", bytes)
    })
  }

  const toText = async () => {
    if (!file) return
    await run("to-markdown", async () => {
      const { PDFDocument } = await import("pdf-lib")
      const pdfjs = await import("pdfjs-dist")
      pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs"
      const doc = await pdfjs.getDocument({ data: file.bytes.slice() }).promise
      const lines: string[] = []
      for (let p = 1; p <= doc.numPages; p++) {
        const page = await doc.getPage(p)
        const content = await page.getTextContent()
        const text = content.items.map((item) => ("str" in item ? item.str : "")).join(" ")
        lines.push(`## Page ${p}\n\n${text.trim()}`)
      }
      void PDFDocument
      const markdown = lines.join("\n\n")
      downloadBlob(new Blob([markdown], { type: "text/markdown" }), file.name.replace(/\.pdf$/i, ".md"))
      showToast("Markdown exported.")
    })
  }

  const compress = async () => {
    if (!file) return
    await run("compress", async () => {
      const { compressPdf } = await import("@/modules/seg-07-pdf-suite/lib/pdf-engine")
      const bytes = await compressPdf(file, "medium")
      emit(file.name.replace(/\.pdf$/i, "-compressed.pdf"), bytes)
    })
  }

  const bytesToB64 = (bytes: Uint8Array): string => {
    let binary = ""
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    return btoa(binary)
  }

  const callBackendFile = async (path: string, filename: string, params: Record<string, unknown> = {}) => {
    if (!file) return
    const res = await fetch(`http://127.0.0.1:23005/api/pdf${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pdf_b64: bytesToB64(file.bytes), params }),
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
      return
    }
    emit(filename, new Uint8Array(await res.arrayBuffer()))
  }

  const postForPdf = async (path: string, body: unknown, outName: string) => {
    const res = await fetch(`http://127.0.0.1:23005/api/pdf${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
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
      return
    }
    emit(outName, new Uint8Array(await res.arrayBuffer()))
  }

  const htmlToPdf = async () => {
    if (!html.trim()) return
    await run("html", async () => {
      await postForPdf("/html-to-pdf", { html }, "html-export.pdf")
    })
  }

  const urlToPdf = async () => {
    if (!url.trim()) return
    await run("url", async () => {
      await postForPdf("/url-to-pdf", { url: url.trim() }, "url-export.pdf")
    })
  }

  const officeToPdf = async () => {
    if (!office) return
    await run("office", async () => {
      await postForPdf("/office-to-pdf", { pdf_b64: bytesToB64(office.bytes), params: { filename: office.name } }, office.name.replace(/\.[^.]+$/, "") + ".pdf")
    })
  }

  const toPdfA = async () => {
    if (!file) return
    await run("pdfa", async () => {
      await postForPdf("/to-pdfa", { pdf_b64: bytesToB64(file.bytes), params: {} }, file.name.replace(/\.pdf$/i, "") + "-pdfa.pdf")
    })
  }

  const toOffice = async (target: "docx" | "pptx" | "xlsx") => {
    if (!file) return
    await run(target, async () => {
      const res = await fetch("http://127.0.0.1:23005/api/pdf/to-office", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pdf_b64: bytesToB64(file.bytes), params: { target } }),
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
        return
      }
      const data = (await res.json()) as { ok?: boolean; filename?: string; mime?: string; file_b64?: string }
      if (!data.file_b64) {
        showToast("Converter returned no file.")
        return
      }
      const binary = atob(data.file_b64)
      const bytes = new Uint8Array(binary.length)
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
      downloadBlob(new Blob([bytes], { type: data.mime || "application/octet-stream" }), data.filename || `converted.${target}`)
      showToast(`Converted to ${target.toUpperCase()}.`)
    })
  }

  return (
    <div className="space-y-2">
      <div className="rounded-lg border border-border bg-muted/20 p-2">
        <div className="mb-1.5 text-[11px] font-semibold">PDF to JPG/PNG</div>
        <div className="flex items-center gap-2">
          <span className="text-[10px] text-muted-foreground">Scale</span>
          <input type="range" min={0.5} max={3} step={0.1} value={scale} onChange={(e) => setScale(Number(e.target.value))} className="flex-1 accent-primary" />
          <span className="font-mono text-[10px]">{scale.toFixed(1)}x</span>
        </div>
        <Button type="button" size="sm" className="mt-2 h-7 text-[11px]" disabled={!file || !!busy} onClick={() => void pdfToImages()}>
          Render pages to PNG (ZIP)
        </Button>
      </div>

      <div className="rounded-lg border border-border bg-muted/20 p-2">
        <div className="mb-1.5 text-[11px] font-semibold">JPG/PNG to PDF</div>
        <input
          ref={imgRef}
          type="file"
          accept="image/png,image/jpeg"
          multiple
          className="hidden"
          onChange={async (e) => {
            const files = Array.from(e.target.files ?? [])
            e.target.value = ""
            const loaded: Array<{ name: string; bytes: Uint8Array; mime: string }> = []
            for (const f of files) loaded.push({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()), mime: f.type || "image/png" })
            setImages((prev) => [...prev, ...loaded])
          }}
        />
        <div className="space-y-1">
          {images.map((img, i) => (
            <div key={`${img.name}-${i}`} className="flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-[10px]">
              <span className="truncate">{img.name}</span>
              <button type="button" className="ml-auto text-muted-foreground" onClick={() => setImages((prev) => prev.filter((_, idx) => idx !== i))} aria-label="Remove">×</button>
            </div>
          ))}
        </div>
        <div className="mt-1.5 flex gap-1.5">
          <Button type="button" size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => imgRef.current?.click()}>Add images</Button>
          <Button type="button" size="sm" className="h-7 text-[11px]" disabled={!images.length || !!busy} onClick={() => void imagesToPdf()}>Build PDF</Button>
        </div>
      </div>

      <div className="rounded-lg border border-border bg-muted/20 p-2">
        <div className="mb-1.5 text-[11px] font-semibold">PDF to Markdown / Text</div>
        <Button type="button" size="sm" className="h-7 text-[11px]" disabled={!file || !!busy} onClick={() => void toText()}>
          Extract Markdown
        </Button>
      </div>

      <div className="rounded-lg border border-border bg-muted/20 p-2">
        <div className="mb-1.5 text-[11px] font-semibold">Compress PDF (medium)</div>
        <Button type="button" size="sm" className="h-7 text-[11px]" disabled={!file || !!busy} onClick={() => void compress()}>
          Compress
        </Button>
      </div>

      <div className="rounded-lg border border-border bg-muted/20 p-2">
        <div className="mb-1.5 text-[11px] font-semibold">PDF to Word / PPT / Excel (backend)</div>
        <div className="flex flex-wrap gap-1.5">
          <Button type="button" size="sm" variant="outline" className="h-7 text-[11px]" disabled={!file || !!busy} onClick={() => void toOffice("docx")}>
            Word (.docx)
          </Button>
          <Button type="button" size="sm" variant="outline" className="h-7 text-[11px]" disabled={!file || !!busy} onClick={() => void toOffice("pptx")}>
            PowerPoint (.pptx)
          </Button>
          <Button type="button" size="sm" variant="outline" className="h-7 text-[11px]" disabled={!file || !!busy} onClick={() => void toOffice("xlsx")}>
            Excel (.xlsx)
          </Button>
        </div>
      </div>

      <div className="rounded-lg border border-border bg-muted/20 p-2">
        <div className="mb-1.5 text-[11px] font-semibold">PDF to PDF/A (ISO archive via Ghostscript)</div>
        <Button type="button" size="sm" className="h-7 text-[11px]" disabled={!file || !!busy} onClick={() => void toPdfA()}>
          Convert to PDF/A
        </Button>
        <p className="mt-1.5 text-[10px] leading-snug text-muted-foreground">
          Ghostscript is used when installed. Otherwise a PDF/A-1b XMP metadata fallback is returned and has not been validated with a full PDF/A conformance validator.
        </p>
      </div>

      <div className="rounded-lg border border-border bg-muted/20 p-2">
        <div className="mb-1.5 text-[11px] font-semibold">Word / PowerPoint / Excel to PDF (LibreOffice)</div>
        <input
          ref={officeRef}
          type="file"
          accept=".docx,.doc,.pptx,.ppt,.xlsx,.xls,.odt,.rtf"
          className="hidden"
          onChange={async (e) => {
            const f = e.target.files?.[0]
            e.target.value = ""
            if (f) setOffice({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })
          }}
        />
        <div className="flex items-center gap-1.5">
          <Button type="button" size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => officeRef.current?.click()}>
            {office ? office.name : "Choose Office file"}
          </Button>
          <Button type="button" size="sm" className="h-7 text-[11px]" disabled={!office || !!busy} onClick={() => void officeToPdf()}>
            Convert to PDF
          </Button>
        </div>
      </div>

      <div className="rounded-lg border border-border bg-muted/20 p-2">
        <div className="mb-1.5 text-[11px] font-semibold">HTML to PDF (LibreOffice)</div>
        <textarea
          value={html}
          onChange={(e) => setHtml(e.target.value)}
          rows={3}
          placeholder="<h1>Hello</h1><p>HTML snippet</p>"
          className="w-full rounded-md border border-border bg-background px-2 py-1 font-mono text-[11px]"
        />
        <Button type="button" size="sm" className="mt-1.5 h-7 text-[11px]" disabled={!html.trim() || !!busy} onClick={() => void htmlToPdf()}>
          Render HTML to PDF
        </Button>
      </div>

      <div className="rounded-lg border border-border bg-muted/20 p-2">
        <div className="mb-1.5 text-[11px] font-semibold">URL to PDF (HTML pages only)</div>
        <div className="flex items-center gap-1.5">
          <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com" className="h-8 text-xs" />
          <Button type="button" size="sm" className="h-7 shrink-0 text-[11px]" disabled={!url.trim() || !!busy} onClick={() => void urlToPdf()}>
            Fetch &amp; print
          </Button>
        </div>
      </div>

      <div className="rounded-lg border border-border bg-muted/20 p-2">
        <div className="mb-1.5 text-[11px] font-semibold">Repair PDF (backend structure rebuild)</div>
        <Button
          type="button"
          size="sm"
          className="h-7 text-[11px]"
          disabled={!file || !!busy}
          onClick={() => void run("repair", async () => {
            if (file) await callBackendFile("/repair", file.name.replace(/\.pdf$/i, "-repaired.pdf"))
          })}
        >
          Repair PDF
        </Button>
      </div>
    </div>
  )
}
