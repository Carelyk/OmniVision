import { PDFDocument, PDFForm, PDFTextField, PDFCheckBox, PDFDropdown, PDFRadioGroup, StandardFonts, degrees, rgb } from "pdf-lib"
import type { PdfFile } from "@/modules/seg-07-pdf-suite/lib/pdf-engine"

export interface FormFieldInfo {
  name: string
  kind: "text" | "checkbox" | "dropdown" | "radio" | "other"
  value: string
  options?: string[]
}

export async function detectFormFields(file: PdfFile): Promise<FormFieldInfo[]> {
  const doc = await PDFDocument.load(file.bytes, { ignoreEncryption: true })
  const form = doc.getForm()
  const fields = form.getFields()
  return fields.map((field) => {
    const name = field.getName()
    if (field instanceof PDFTextField) {
      return { name, kind: "text" as const, value: field.getText() ?? "" }
    }
    if (field instanceof PDFCheckBox) {
      return { name, kind: "checkbox" as const, value: field.isChecked() ? "true" : "false" }
    }
    if (field instanceof PDFDropdown) {
      return { name, kind: "dropdown" as const, value: (field.getSelected()[0] ?? ""), options: field.getOptions() }
    }
    if (field instanceof PDFRadioGroup) {
      return { name, kind: "radio" as const, value: field.getSelected() ?? "", options: field.getOptions() }
    }
    return { name, kind: "other" as const, value: "" }
  })
}

export async function fillFormFields(file: PdfFile, values: Record<string, string>): Promise<Uint8Array> {
  const doc = await PDFDocument.load(file.bytes, { ignoreEncryption: true })
  const form: PDFForm = doc.getForm()
  for (const [name, value] of Object.entries(values)) {
    try {
      const field = form.getField(name)
      if (field instanceof PDFTextField) field.setText(value)
      else if (field instanceof PDFCheckBox) {
        if (value === "true") field.check()
        else field.uncheck()
      } else if (field instanceof PDFDropdown) field.select(value)
      else if (field instanceof PDFRadioGroup) field.select(value)
    } catch {
      // skip unknown field
    }
  }
  return await doc.save()
}

export async function drawShape(
  file: PdfFile,
  shape: { kind: "rect" | "ellipse" | "line"; x: number; y: number; w: number; h: number; color: string },
  pageIndex = 0,
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(file.bytes, { ignoreEncryption: true })
  const pages = doc.getPages()
  const page = pages[Math.max(0, Math.min(pages.length - 1, pageIndex))]
  const { height } = page.getSize()
  const col = hexToRgb(shape.color)
  const y = height - shape.y - shape.h
  if (shape.kind === "rect") {
    page.drawRectangle({ x: shape.x, y, width: shape.w, height: shape.h, borderColor: col, borderWidth: 2 })
  } else if (shape.kind === "ellipse") {
    page.drawEllipse({ x: shape.x + shape.w / 2, y: y + shape.h / 2, xScale: shape.w / 2, yScale: shape.h / 2, borderColor: col, borderWidth: 2 })
  } else {
    page.drawLine({ start: { x: shape.x, y: height - shape.y }, end: { x: shape.x + shape.w, y: height - shape.y - shape.h }, thickness: 2, color: col })
  }
  return await doc.save()
}

export async function stampImage(
  file: PdfFile,
  pngBytes: Uint8Array,
  pageIndex = 0,
  x = 80,
  y = 80,
  width = 140,
  rotation = 0,
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(file.bytes, { ignoreEncryption: true })
  const img = await doc.embedPng(pngBytes)
  const pages = doc.getPages()
  const page = pages[Math.max(0, Math.min(pages.length - 1, pageIndex))]
  const height = (img.height / img.width) * width
  page.drawImage(img, { x, y, width, height, rotate: degrees(rotation) })
  return await doc.save()
}

export async function extractText(file: PdfFile): Promise<string> {
  const doc = await PDFDocument.load(file.bytes, { ignoreEncryption: true })
  void doc
  return ""
}

export async function addHeaderFooter(file: PdfFile, header: string, footer: string): Promise<Uint8Array> {
  const doc = await PDFDocument.load(file.bytes, { ignoreEncryption: true })
  const font = await doc.embedFont(StandardFonts.Helvetica)
  doc.getPages().forEach((page, i) => {
    const { width, height } = page.getSize()
    if (header.trim()) page.drawText(header, { x: 40, y: height - 30, size: 10, font, color: rgb(0.25, 0.25, 0.3) })
    const label = footer.trim() ? `${footer} ${i + 1}` : `${i + 1}`
    page.drawText(label, { x: width / 2 - 10, y: 18, size: 10, font, color: rgb(0.35, 0.35, 0.4) })
  })
  return await doc.save()
}

export function hexToRgb(hex: string) {
  const clean = hex.replace("#", "")
  const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean.padEnd(6, "0")
  const r = parseInt(full.slice(0, 2), 16) / 255
  const g = parseInt(full.slice(2, 4), 16) / 255
  const b = parseInt(full.slice(4, 6), 16) / 255
  return rgb(Number.isFinite(r) ? r : 0, Number.isFinite(g) ? g : 0, Number.isFinite(b) ? b : 0)
}
