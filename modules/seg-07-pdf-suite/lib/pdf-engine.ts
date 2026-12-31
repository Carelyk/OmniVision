import { PDFDocument, StandardFonts, degrees, rgb } from "pdf-lib"
import JSZip from "jszip"

export interface PdfFile {
  name: string
  bytes: Uint8Array
}

export async function mergePdfs(files: PdfFile[], order?: number[]): Promise<Uint8Array> {
  const out = await PDFDocument.create()
  const ordered = order ? order.map((i) => files[i]).filter(Boolean) : files
  for (const file of ordered) {
    const doc = await PDFDocument.load(file.bytes, { ignoreEncryption: true })
    const pages = await out.copyPages(doc, doc.getPageIndices())
    for (const page of pages) out.addPage(page)
  }
  return await out.save()
}

export async function splitPdf(file: PdfFile, ranges: string): Promise<{ name: string; bytes: Uint8Array }[]> {
  const src = await PDFDocument.load(file.bytes, { ignoreEncryption: true })
  const total = src.getPageCount()
  const parts: number[][] = []
  const tokens = ranges.split(",").map((t) => t.trim()).filter(Boolean)
  if (tokens.length === 0) {
    for (let i = 0; i < total; i++) parts.push([i])
  } else {
    for (const token of tokens) {
      const [a, b] = token.split("-").map((v) => parseInt(v, 10))
      if (Number.isNaN(a)) continue
      const start = Math.max(1, a)
      const end = Math.min(total, Number.isNaN(b) ? a : b)
      const list: number[] = []
      for (let p = start; p <= end; p++) list.push(p - 1)
      if (list.length) parts.push(list)
    }
  }
  const base = file.name.replace(/\.pdf$/i, "")
  const results: { name: string; bytes: Uint8Array }[] = []
  for (let i = 0; i < parts.length; i++) {
    const doc = await PDFDocument.create()
    const pages = await doc.copyPages(src, parts[i])
    for (const page of pages) doc.addPage(page)
    results.push({ name: `${base}-part-${i + 1}.pdf`, bytes: await doc.save() })
  }
  return results
}

export async function organizePages(file: PdfFile, keep: number[], removeIdx: number[]): Promise<Uint8Array> {
  const src = await PDFDocument.load(file.bytes, { ignoreEncryption: true })
  const removeSet = new Set(removeIdx)
  const indices = keep.filter((i) => i >= 0 && i < src.getPageCount() && !removeSet.has(i))
  const doc = await PDFDocument.create()
  const pages = await doc.copyPages(src, indices)
  for (const page of pages) doc.addPage(page)
  return await doc.save()
}

export async function rotatePdf(file: PdfFile, angle: number, pageIndex?: number): Promise<Uint8Array> {
  const doc = await PDFDocument.load(file.bytes, { ignoreEncryption: true })
  const pages = doc.getPages()
  pages.forEach((page, i) => {
    if (pageIndex === undefined || i === pageIndex) {
      page.setRotation(degrees((page.getRotation().angle + angle) % 360))
    }
  })
  return await doc.save()
}

export async function cropMargins(file: PdfFile, margin: { left: number; bottom: number; right: number; top: number }): Promise<Uint8Array> {
  const doc = await PDFDocument.load(file.bytes, { ignoreEncryption: true })
  for (const page of doc.getPages()) {
    const box = page.getCropBox()
    const next = {
      x: box.x + margin.left,
      y: box.y + margin.bottom,
      width: Math.max(20, box.width - margin.left - margin.right),
      height: Math.max(20, box.height - margin.top - margin.bottom),
    }
    page.setCropBox(next.x, next.y, next.width, next.height)
  }
  return await doc.save()
}

export async function compressPdf(file: PdfFile, level: "low" | "medium" | "extreme"): Promise<Uint8Array> {
  const doc = await PDFDocument.load(file.bytes, { ignoreEncryption: true })
  doc.setTitle("")
  doc.setSubject("")
  doc.setKeywords([])
  if (level !== "low") doc.setProducer("OmniVision")
  const bytes = await doc.save({ useObjectStreams: level !== "low", addDefaultPage: false })
  return bytes
}

export async function imageToPdf(images: Array<{ name: string; bytes: Uint8Array; mime: string }>, margin = 24): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  for (const img of images) {
    const embedded = img.mime.includes("jpeg") || img.mime.includes("jpg") ? await doc.embedJpg(img.bytes) : await doc.embedPng(img.bytes)
    const maxW = 595 - margin * 2
    const maxH = 842 - margin * 2
    const scale = Math.min(maxW / embedded.width, maxH / embedded.height, 1)
    const w = embedded.width * scale
    const h = embedded.height * scale
    const page = doc.addPage([595, 842])
    page.drawImage(embedded, { x: (595 - w) / 2, y: (842 - h) / 2, width: w, height: h })
  }
  return await doc.save()
}

export async function addWatermark(file: PdfFile, text: string, opacity = 0.25, tiled = true): Promise<Uint8Array> {
  const doc = await PDFDocument.load(file.bytes, { ignoreEncryption: true })
  const font = await doc.embedFont(StandardFonts.HelveticaBold)
  for (const page of doc.getPages()) {
    const { width, height } = page.getSize()
    const size = Math.max(18, Math.min(width, height) / 12)
    const positions = tiled
      ? [
          { x: width * 0.15, y: height * 0.25 },
          { x: width * 0.55, y: height * 0.55 },
          { x: width * 0.25, y: height * 0.75 },
        ]
      : [{ x: width * 0.2, y: height * 0.45 }]
    for (const pos of positions) {
      page.drawText(text, { x: pos.x, y: pos.y, size, font, color: rgb(0.6, 0.6, 0.65), opacity, rotate: degrees(35) })
    }
  }
  return await doc.save()
}

export async function addPageNumbers(file: PdfFile, prefix = ""): Promise<Uint8Array> {
  const doc = await PDFDocument.load(file.bytes, { ignoreEncryption: true })
  const font = await doc.embedFont(StandardFonts.Courier)
  doc.getPages().forEach((page, i) => {
    const { width } = page.getSize()
    const label = `${prefix}${i + 1}`
    const textWidth = font.widthOfTextAtSize(label, 10)
    page.drawText(label, { x: (width - textWidth) / 2, y: 18, size: 10, font, color: rgb(0.35, 0.35, 0.4) })
  })
  return await doc.save()
}

export async function editPdfText(file: PdfFile, text: string, pageIndex = 0): Promise<Uint8Array> {
  const doc = await PDFDocument.load(file.bytes, { ignoreEncryption: true })
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const pages = doc.getPages()
  const page = pages[Math.max(0, Math.min(pages.length - 1, pageIndex))]
  const { height } = page.getSize()
  page.drawText(text, { x: 40, y: height - 60, size: 14, font, color: rgb(0.1, 0.1, 0.1) })
  return await doc.save()
}

export async function placeSignature(file: PdfFile, pngBytes: Uint8Array, pageIndex = 0, x = 80, y = 80, width = 160): Promise<Uint8Array> {
  const doc = await PDFDocument.load(file.bytes, { ignoreEncryption: true })
  const img = await doc.embedPng(pngBytes)
  const pages = doc.getPages()
  const page = pages[Math.max(0, Math.min(pages.length - 1, pageIndex))]
  const height = (img.height / img.width) * width
  page.drawImage(img, { x, y, width, height })
  return await doc.save()
}

export async function redactArea(file: PdfFile, x: number, y: number, width: number, height: number): Promise<Uint8Array> {
  const doc = await PDFDocument.load(file.bytes, { ignoreEncryption: true })
  for (const page of doc.getPages()) {
    page.drawRectangle({ x, y, width, height, color: rgb(0, 0, 0) })
  }
  return await doc.save()
}

export async function renderPdfPage(bytes: Uint8Array, pageNumber: number, scale = 1.25): Promise<{ dataUrl: string; width: number; height: number; text: string }> {
  const pdfjs = await import("pdfjs-dist")
  pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs"
  const task = pdfjs.getDocument({ data: bytes.slice() })
  const doc = await task.promise
  const page = await doc.getPage(pageNumber)
  const viewport = page.getViewport({ scale })
  const canvas = document.createElement("canvas")
  canvas.width = Math.ceil(viewport.width)
  canvas.height = Math.ceil(viewport.height)
  const ctx = canvas.getContext("2d")
  if (!ctx) throw new Error("Canvas 2D unavailable")
  await page.render({ canvas, viewport }).promise
  const textContent = await page.getTextContent()
  const text = textContent.items.map((item) => ("str" in item ? item.str : "")).join(" ")
  return { dataUrl: canvas.toDataURL("image/png"), width: canvas.width, height: canvas.height, text }
}

export async function zipFiles(entries: Array<{ name: string; bytes: Uint8Array }>): Promise<Blob> {
  const zip = new JSZip()
  for (const entry of entries) zip.file(entry.name, entry.bytes)
  return await zip.generateAsync({ type: "blob" })
}
