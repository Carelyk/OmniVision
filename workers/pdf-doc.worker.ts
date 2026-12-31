/// <reference lib="webworker" />

import { PDFDocument, degrees } from "pdf-lib"

export type PdfWorkerTask =
  | { kind: "merge"; files: Array<{ name: string; bytes: ArrayBuffer }> }
  | { kind: "split"; bytes: ArrayBuffer; ranges: string }
  | { kind: "rotate"; bytes: ArrayBuffer; angle: number; pageIndex?: number }
  | { kind: "page-count"; bytes: ArrayBuffer }
  | { kind: "organize"; bytes: ArrayBuffer; keep: number[] }

export interface PdfWorkerRequest {
  id: number
  task: PdfWorkerTask
}

export interface PdfWorkerResponse {
  id: number
  ok: boolean
  error?: string
  pageCount?: number
  files?: Array<{ name: string; bytes: ArrayBuffer }>
  bytes?: ArrayBuffer
}

const ctx = self as unknown as DedicatedWorkerGlobalScope

function toTransferable(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy.buffer
}

async function handle(task: PdfWorkerTask): Promise<{ files?: Array<{ name: string; bytes: ArrayBuffer }>; bytes?: ArrayBuffer; pageCount?: number }> {
  if (task.kind === "page-count") {
    const doc = await PDFDocument.load(task.bytes, { ignoreEncryption: true })
    return { pageCount: doc.getPageCount() }
  }
  if (task.kind === "merge") {
    const out = await PDFDocument.create()
    for (const file of task.files) {
      const doc = await PDFDocument.load(file.bytes, { ignoreEncryption: true })
      const pages = await out.copyPages(doc, doc.getPageIndices())
      for (const page of pages) out.addPage(page)
    }
    return { bytes: toTransferable(await out.save()) }
  }
  if (task.kind === "split") {
    const src = await PDFDocument.load(task.bytes, { ignoreEncryption: true })
    const total = src.getPageCount()
    const tokens = task.ranges.split(",").map((t) => t.trim()).filter(Boolean)
    const parts: number[][] = []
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
    const files: Array<{ name: string; bytes: ArrayBuffer }> = []
    for (let i = 0; i < parts.length; i++) {
      const doc = await PDFDocument.create()
      const pages = await doc.copyPages(src, parts[i])
      for (const page of pages) doc.addPage(page)
      files.push({ name: `part-${i + 1}.pdf`, bytes: toTransferable(await doc.save()) })
    }
    return { files }
  }
  if (task.kind === "rotate") {
    const doc = await PDFDocument.load(task.bytes, { ignoreEncryption: true })
    doc.getPages().forEach((page, i) => {
      if (task.pageIndex === undefined || i === task.pageIndex) {
        page.setRotation(degrees((page.getRotation().angle + task.angle) % 360))
      }
    })
    return { bytes: toTransferable(await doc.save()) }
  }
  const src = await PDFDocument.load(task.bytes, { ignoreEncryption: true })
  const doc = await PDFDocument.create()
  const valid = task.keep.filter((i) => i >= 0 && i < src.getPageCount())
  const pages = await doc.copyPages(src, valid)
  for (const page of pages) doc.addPage(page)
  return { bytes: toTransferable(await doc.save()) }
}

ctx.onmessage = async (event: MessageEvent<PdfWorkerRequest>) => {
  const { id, task } = event.data
  try {
    const result = await handle(task)
    const transfer: Transferable[] = []
    if (result.bytes) transfer.push(result.bytes)
    for (const file of result.files ?? []) transfer.push(file.bytes)
    const response: PdfWorkerResponse = { id, ok: true, ...result }
    ctx.postMessage(response, transfer)
  } catch (error) {
    const response: PdfWorkerResponse = { id, ok: false, error: error instanceof Error ? error.message : String(error) }
    ctx.postMessage(response)
  }
}

export {}
