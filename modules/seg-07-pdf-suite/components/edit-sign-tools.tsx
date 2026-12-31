"use client"

import * as React from "react"
import { Button } from "@/modules/shared-core/components/ui/button"
import { Input } from "@/modules/shared-core/components/ui/input"
import { showToast } from "@/modules/shared-core/state/studio-store"
import type { PdfToolProps } from "@/modules/seg-07-pdf-suite/components/pdf-suite-panel"
import { addPageNumbers, addWatermark, editPdfText, placeSignature, redactArea } from "@/modules/seg-07-pdf-suite/lib/pdf-engine"
import { detectFormFields, drawShape, fillFormFields, type FormFieldInfo } from "@/modules/seg-07-pdf-suite/lib/pdf-ops-extra"
import { dataUrlToBytes, deleteVaultEntry, listVault, saveVaultEntry, type VaultEntry } from "@/modules/seg-07-pdf-suite/lib/signature-vault"

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-border bg-muted/20 p-2">
      <div className="mb-1.5 text-[11px] font-semibold">{title}</div>
      {children}
    </div>
  )
}

export function EditSignTools({ file, emit }: PdfToolProps) {
  const [text, setText] = React.useState("")
  const [pageIndex, setPageIndex] = React.useState(0)
  const [watermark, setWatermark] = React.useState("CONFIDENTIAL")
  const [opacity, setOpacity] = React.useState(0.22)
  const [tiled, setTiled] = React.useState(true)
  const [prefix, setPrefix] = React.useState("")
  const [busy, setBusy] = React.useState<string | null>(null)
  const [shape, setShape] = React.useState<"rect" | "ellipse" | "line">("rect")
  const [shapeRect, setShapeRect] = React.useState({ x: 60, y: 60, w: 200, h: 90 })
  const [redact, setRedact] = React.useState({ x: 80, y: 120, w: 240, h: 40 })
  const [fields, setFields] = React.useState<FormFieldInfo[]>([])
  const [fieldValues, setFieldValues] = React.useState<Record<string, string>>({})
  const [vault, setVault] = React.useState<VaultEntry[]>([])
  const [sigName, setSigName] = React.useState("")
  const [sigPad, setSigPad] = React.useState<"draw" | "upload">("draw")
  const [sigUpload, setSigUpload] = React.useState<string | null>(null)
  const padRef = React.useRef<HTMLCanvasElement | null>(null)
  const drawing = React.useRef(false)
  const uploadRef = React.useRef<HTMLInputElement | null>(null)

  const refreshVault = React.useCallback(async () => {
    try {
      setVault(await listVault())
    } catch {
      setVault([])
    }
  }, [])

  React.useEffect(() => {
    const id = window.setTimeout(() => void refreshVault(), 0)
    return () => window.clearTimeout(id)
  }, [refreshVault])

  React.useEffect(() => {
    const id = window.setTimeout(() => {
      setFields([])
      setFieldValues({})
      if (!file) return
      detectFormFields(file)
        .then((list) => {
          setFields(list)
          setFieldValues(Object.fromEntries(list.map((f) => [f.name, f.value])))
        })
        .catch(() => undefined)
    }, 0)
    return () => window.clearTimeout(id)
  }, [file])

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

  const addText = async () => {
    if (!file || !text.trim()) return
    await run("edit", async () => {
      const bytes = await editPdfText(file, text.trim(), pageIndex)
      emit(file.name.replace(/\.pdf$/i, "-edited.pdf"), bytes)
    })
  }

  const addShape = async () => {
    if (!file) return
    await run("shape", async () => {
      const bytes = await drawShape(file, { kind: shape, ...shapeRect, color: "#8B5CF6" }, pageIndex)
      emit(file.name.replace(/\.pdf$/i, "-shapes.pdf"), bytes)
    })
  }

  const applyWatermark = async () => {
    if (!file || !watermark.trim()) return
    await run("watermark", async () => {
      const bytes = await addWatermark(file, watermark.trim(), opacity, tiled)
      emit(file.name.replace(/\.pdf$/i, "-watermarked.pdf"), bytes)
    })
  }

  const numberPages = async () => {
    if (!file) return
    await run("numbers", async () => {
      const bytes = await addPageNumbers(file, prefix)
      emit(file.name.replace(/\.pdf$/i, "-numbered.pdf"), bytes)
    })
  }

  const applyRedact = async () => {
    if (!file) return
    await run("redact", async () => {
      const bytes = await redactArea(file, redact.x, redact.y, redact.w, redact.h)
      emit(file.name.replace(/\.pdf$/i, "-redacted.pdf"), bytes)
    })
  }

  const saveSignature = async (dataUrl: string) => {
    if (!sigName.trim()) {
      showToast("Name the signature or stamp first.")
      return
    }
    try {
      await saveVaultEntry({ name: sigName.trim(), dataUrl })
      setSigName("")
      setSigUpload(null)
      clearPad()
      await refreshVault()
      showToast("Saved to the Signature & Stamp Vault.")
    } catch (error) {
      showToast(error instanceof Error ? error.message : "Vault save failed")
    }
  }

  const clearPad = () => {
    const canvas = padRef.current
    if (!canvas) return
    const ctx = canvas.getContext("2d")
    if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height)
  }

  const padPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = padRef.current
    if (!canvas) return { x: 0, y: 0 }
    const r = canvas.getBoundingClientRect()
    return { x: ((e.clientX - r.left) / r.width) * canvas.width, y: ((e.clientY - r.top) / r.height) * canvas.height }
  }

  const stampVault = async (entry: VaultEntry) => {
    if (!file) return
    await run("sign", async () => {
      const bytes = await placeSignature(file, dataUrlToBytes(entry.dataUrl), pageIndex, 70, 70, 150)
      emit(file.name.replace(/\.pdf$/i, "-signed.pdf"), bytes)
    })
  }

  const saveFields = async () => {
    if (!file) return
    await run("forms", async () => {
      const bytes = await fillFormFields(file, fieldValues)
      emit(file.name.replace(/\.pdf$/i, "-filled.pdf"), bytes)
    })
  }

  return (
    <div className="space-y-2">
      <Section title="Edit PDF: text (page overlay)">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={2}
          placeholder="Text to place near the top of the page"
          className="w-full rounded-md border border-border bg-background px-2 py-1 text-xs"
        />
        <div className="mt-1.5 flex items-center gap-2">
          <span className="text-[10px] text-muted-foreground">Page index</span>
          <Input type="number" min={0} value={pageIndex} onChange={(e) => setPageIndex(Math.max(0, Number(e.target.value) || 0))} className="h-8 w-20 text-xs" />
          <Button type="button" size="sm" className="h-7 text-[11px]" disabled={!file || !!busy} onClick={() => void addText()}>
            Add text
          </Button>
        </div>
      </Section>

      <Section title="Edit PDF: vector shapes">
        <div className="flex items-center gap-1.5">
          <select value={shape} onChange={(e) => setShape(e.target.value as "rect" | "ellipse" | "line")} className="h-8 rounded-md border border-border bg-background px-2 text-xs">
            <option value="rect">Rectangle</option>
            <option value="ellipse">Ellipse</option>
            <option value="line">Line</option>
          </select>
          {(["x", "y", "w", "h"] as const).map((k) => (
            <Input
              key={k}
              type="number"
              value={shapeRect[k]}
              onChange={(e) => setShapeRect((prev) => ({ ...prev, [k]: Number(e.target.value) || 0 }))}
              className="h-8 w-16 text-xs"
              aria-label={k}
            />
          ))}
        </div>
        <Button type="button" size="sm" className="mt-1.5 h-7 text-[11px]" disabled={!file || !!busy} onClick={() => void addShape()}>
          Draw shape
        </Button>
      </Section>

      <Section title="Sign PDF & Signature Vault">
        <div className="flex gap-1.5">
          <Input value={sigName} onChange={(e) => setSigName(e.target.value)} placeholder="Signature name" className="h-8 text-xs" />
        </div>
        <div className="mt-1.5 flex items-center gap-1.5">
          <select value={sigPad} onChange={(e) => setSigPad(e.target.value as "draw" | "upload")} className="h-8 rounded-md border border-border bg-background px-2 text-xs">
            <option value="draw">Draw pad</option>
            <option value="upload">Upload PNG</option>
          </select>
          {sigPad === "draw" ? (
            <Button type="button" size="sm" variant="outline" className="h-7 text-[11px]" onClick={clearPad}>Clear</Button>
          ) : (
            <>
              <Button type="button" size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => uploadRef.current?.click()}>Upload</Button>
              <input
                ref={uploadRef}
                type="file"
                accept="image/png"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  e.target.value = ""
                  if (!f) return
                  const reader = new FileReader()
                  reader.onload = () => setSigUpload(String(reader.result))
                  reader.readAsDataURL(f)
                }}
              />
            </>
          )}
        </div>
        {sigPad === "draw" ? (
          <canvas
            ref={padRef}
            width={300}
            height={110}
            className="mt-1.5 h-28 w-full cursor-crosshair touch-none rounded-md border border-border bg-white"
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              drawing.current = true
              const p = padPoint(e)
              const ctx = padRef.current?.getContext("2d")
              if (ctx) {
                ctx.beginPath()
                ctx.moveTo(p.x, p.y)
                ctx.lineWidth = 2.5
                ctx.lineCap = "round"
                ctx.strokeStyle = "#111114"
              }
            }}
            onPointerMove={(e) => {
              if (!drawing.current) return
              const ctx = padRef.current?.getContext("2d")
              if (!ctx) return
              const p = padPoint(e)
              ctx.lineTo(p.x, p.y)
              ctx.stroke()
            }}
            onPointerUp={() => {
              drawing.current = false
            }}
          />
        ) : sigUpload ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={sigUpload} alt="Signature upload preview" className="mt-1.5 h-28 w-full rounded-md border border-border bg-white object-contain" />
        ) : null}
        <div className="mt-1.5 flex gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 text-[11px]"
            onClick={() => {
              if (sigPad === "upload") {
                if (sigUpload) void saveSignature(sigUpload)
                return
              }
              const canvas = padRef.current
              if (canvas) void saveSignature(canvas.toDataURL("image/png"))
            }}
          >
            Save to vault
          </Button>
          <span className="self-center text-[10px] text-muted-foreground">Stored locally in IndexedDB</span>
        </div>
        {vault.length ? (
          <div className="mt-2 space-y-1">
            {vault.map((entry) => (
              <div key={entry.id} className="flex items-center gap-1.5 rounded-md border border-border bg-background p-1">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={entry.dataUrl} alt={entry.name} className="h-8 w-16 rounded bg-white object-contain" />
                <span className="truncate text-[10px]">{entry.name}</span>
                <Button type="button" size="sm" variant="outline" className="ml-auto h-6 text-[10px]" disabled={!file || !!busy} onClick={() => void stampVault(entry)}>
                  Stamp
                </Button>
                <button type="button" className="px-1 text-[10px] text-muted-foreground" onClick={() => void deleteVaultEntry(entry.id).then(refreshVault)} aria-label="Delete signature">
                  ×
                </button>
              </div>
            ))}
          </div>
        ) : null}
      </Section>

      <Section title="Watermark">
        <Input value={watermark} onChange={(e) => setWatermark(e.target.value)} className="h-8 text-xs" placeholder="Watermark text" />
        <div className="mt-1.5 flex items-center gap-2">
          <span className="text-[10px] text-muted-foreground">Opacity</span>
          <input type="range" min={0.05} max={0.6} step={0.01} value={opacity} onChange={(e) => setOpacity(Number(e.target.value))} className="flex-1 accent-primary" />
          <label className="flex items-center gap-1 text-[10px]">
            <input type="checkbox" checked={tiled} onChange={(e) => setTiled(e.target.checked)} />
            Tiled
          </label>
        </div>
        <Button type="button" size="sm" className="mt-1.5 h-7 text-[11px]" disabled={!file || !!busy} onClick={() => void applyWatermark()}>
          Apply watermark
        </Button>
      </Section>

      <Section title="Page Numbers">
        <div className="flex items-center gap-1.5">
          <Input value={prefix} onChange={(e) => setPrefix(e.target.value)} placeholder="Prefix e.g. V-" className="h-8 text-xs" />
          <Button type="button" size="sm" className="h-7 text-[11px]" disabled={!file || !!busy} onClick={() => void numberPages()}>
            Number
          </Button>
        </div>
      </Section>

      <Section title="Interactive PDF Forms">
        {!file ? (
          <div className="text-[10px] text-muted-foreground">Load a PDF to detect form fields.</div>
        ) : fields.length === 0 ? (
          <div className="text-[10px] text-muted-foreground">No AcroForm fields detected in this document.</div>
        ) : (
          <>
            <div className="space-y-1.5">
              {fields.map((field) => (
                <label key={field.name} className="block space-y-0.5">
                  <span className="block text-[10px] text-muted-foreground">{field.name} ({field.kind})</span>
                  {field.kind === "checkbox" ? (
                    <input
                      type="checkbox"
                      checked={fieldValues[field.name] === "true"}
                      onChange={(e) => setFieldValues((prev) => ({ ...prev, [field.name]: e.target.checked ? "true" : "false" }))}
                    />
                  ) : field.kind === "dropdown" || field.kind === "radio" ? (
                    <select
                      value={fieldValues[field.name] ?? ""}
                      onChange={(e) => setFieldValues((prev) => ({ ...prev, [field.name]: e.target.value }))}
                      className="h-8 w-full rounded-md border border-border bg-background px-2 text-xs"
                    >
                      <option value="">(none)</option>
                      {(field.options ?? []).map((opt) => (
                        <option key={opt} value={opt}>{opt}</option>
                      ))}
                    </select>
                  ) : (
                    <Input
                      value={fieldValues[field.name] ?? ""}
                      onChange={(e) => setFieldValues((prev) => ({ ...prev, [field.name]: e.target.value }))}
                      className="h-8 text-xs"
                    />
                  )}
                </label>
              ))}
            </div>
            <Button type="button" size="sm" className="mt-1.5 h-7 text-[11px]" disabled={!!busy} onClick={() => void saveFields()}>
              Fill &amp; save form
            </Button>
          </>
        )}
      </Section>

      <Section title="Redact PDF (black box)">
        <div className="grid grid-cols-4 gap-1">
          {(["x", "y", "w", "h"] as const).map((k) => (
            <Input
              key={k}
              type="number"
              value={redact[k]}
              onChange={(e) => setRedact((prev) => ({ ...prev, [k]: Number(e.target.value) || 0 }))}
              className="h-8 text-xs"
              aria-label={`redact ${k}`}
            />
          ))}
        </div>
        <Button type="button" size="sm" className="mt-1.5 h-7 text-[11px]" disabled={!file || !!busy} onClick={() => void applyRedact()}>
          Apply redaction
        </Button>
      </Section>
    </div>
  )
}
