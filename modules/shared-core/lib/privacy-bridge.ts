import { computePost } from "@/modules/shared-core/lib/compute-bridge"

export interface ScrubResult {
  ok: boolean
  kind: "pdf" | "image"
  mime: string
  filename: string
  removed: string[]
  file_b64: string
}

function base64ToBlob(b64: string, mime: string): Blob {
  const binary = atob(b64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return new Blob([bytes], { type: mime })
}

export async function stripMetadata(input: { filename: string; blob: Blob }): Promise<{ ok: true; blob: Blob; filename: string; mime: string; removed: string[] } | { ok: false; error: string }> {
  const bytes = new Uint8Array(await input.blob.arrayBuffer())
  let binary = ""
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  const res = await computePost<ScrubResult>("/api/privacy/strip-metadata", {
    filename: input.filename,
    file_b64: btoa(binary),
  })
  if (!res.ok) return { ok: false, error: res.error }
  const data = res.data
  return {
    ok: true,
    blob: base64ToBlob(data.file_b64, data.mime),
    filename: data.filename,
    mime: data.mime,
    removed: data.removed ?? [],
  }
}
