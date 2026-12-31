type PdfWorkerTask =
  | { kind: "merge"; files: Array<{ name: string; bytes: ArrayBuffer }> }
  | { kind: "split"; bytes: ArrayBuffer; ranges: string }
  | { kind: "rotate"; bytes: ArrayBuffer; angle: number; pageIndex?: number }
  | { kind: "page-count"; bytes: ArrayBuffer }
  | { kind: "organize"; bytes: ArrayBuffer; keep: number[] }

interface PdfWorkerResponse {
  id: number
  ok: boolean
  error?: string
  pageCount?: number
  files?: Array<{ name: string; bytes: ArrayBuffer }>
  bytes?: ArrayBuffer
}

let worker: Worker | null = null
let counter = 0
const pending = new Map<number, (value: PdfWorkerResponse | null) => void>()

function getWorker(): Worker | null {
  if (typeof window === "undefined" || typeof Worker === "undefined") return null
  if (worker) return worker
  try {
    worker = new Worker(new URL("../../../workers/pdf-doc.worker.ts", import.meta.url), { type: "module" })
    worker.onmessage = (event: MessageEvent<PdfWorkerResponse>) => {
      const resolve = pending.get(event.data.id)
      if (!resolve) return
      pending.delete(event.data.id)
      resolve(event.data)
    }
    worker.onerror = () => {
      for (const [, resolve] of pending) resolve(null)
      pending.clear()
      worker = null
    }
    return worker
  } catch {
    worker = null
    return null
  }
}

function runTask(task: PdfWorkerTask, transfer: Transferable[]): Promise<PdfWorkerResponse | null> {
  const w = getWorker()
  if (!w) return Promise.resolve(null)
  const id = ++counter
  return new Promise((resolve) => {
    pending.set(id, resolve)
    try {
      w.postMessage({ id, task }, transfer)
    } catch {
      pending.delete(id)
      resolve(null)
    }
  })
}

function transferable(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy.buffer
}

export async function workerMerge(files: Array<{ name: string; bytes: Uint8Array }>): Promise<Uint8Array | null> {
  const payload = files.map((f) => ({ name: f.name, bytes: transferable(f.bytes) }))
  const res = await runTask(
    { kind: "merge", files: payload },
    payload.map((f) => f.bytes),
  )
  if (!res?.ok || !res.bytes) return null
  return new Uint8Array(res.bytes)
}

export async function workerSplit(bytes: Uint8Array, ranges: string): Promise<Array<{ name: string; bytes: Uint8Array }> | null> {
  const buffer = transferable(bytes)
  const res = await runTask({ kind: "split", bytes: buffer, ranges }, [buffer])
  if (!res?.ok || !res.files) return null
  return res.files.map((f) => ({ name: f.name, bytes: new Uint8Array(f.bytes) }))
}

export async function workerRotate(bytes: Uint8Array, angle: number, pageIndex?: number): Promise<Uint8Array | null> {
  const buffer = transferable(bytes)
  const res = await runTask({ kind: "rotate", bytes: buffer, angle, pageIndex }, [buffer])
  if (!res?.ok || !res.bytes) return null
  return new Uint8Array(res.bytes)
}

export async function workerOrganize(bytes: Uint8Array, keep: number[]): Promise<Uint8Array | null> {
  const buffer = transferable(bytes)
  const res = await runTask({ kind: "organize", bytes: buffer, keep }, [buffer])
  if (!res?.ok || !res.bytes) return null
  return new Uint8Array(res.bytes)
}
