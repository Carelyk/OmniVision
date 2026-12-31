import type { BackendHealth } from "@/modules/shared-core/lib/types"

export const COMPUTE_BASE = "http://127.0.0.1:23005"

let cachedHealth: BackendHealth | null = null
let cachedAt = 0
const HEALTH_TTL = 4000

export async function getBackendHealth(force = false): Promise<BackendHealth> {
  const now = Date.now()
  if (!force && cachedHealth && now - cachedAt < HEALTH_TTL) return cachedHealth
  try {
    const res = await fetch(`${COMPUTE_BASE}/health`, { signal: AbortSignal.timeout(1800) })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = (await res.json()) as BackendHealth
    cachedHealth = { ...data, online: true }
  } catch (error) {
    cachedHealth = {
      online: false,
      error: error instanceof Error ? error.message : String(error),
    }
  }
  cachedAt = now
  return cachedHealth
}

export async function computePost<T>(
  path: string,
  body: Record<string, unknown> | FormData,
): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const isForm = body instanceof FormData
    const res = await fetch(`${COMPUTE_BASE}${path}`, {
      method: "POST",
      body: isForm ? body : JSON.stringify(body),
      headers: isForm ? undefined : { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(120000),
    })
    if (!res.ok) {
      let detail = `HTTP ${res.status}`
      try {
        const json = (await res.json()) as { detail?: string }
        if (json.detail) detail = json.detail
      } catch {
        // keep status text
      }
      return { ok: false, error: detail }
    }
    const data = (await res.json()) as T
    return { ok: true, data }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

export async function computeBlob(
  path: string,
  body: Record<string, unknown> | FormData,
): Promise<{ ok: true; blob: Blob } | { ok: false; error: string }> {
  try {
    const isForm = body instanceof FormData
    const res = await fetch(`${COMPUTE_BASE}${path}`, {
      method: "POST",
      body: isForm ? body : JSON.stringify(body),
      headers: isForm ? undefined : { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(120000),
    })
    if (!res.ok) {
      let detail = `HTTP ${res.status}`
      try {
        const json = (await res.json()) as { detail?: string }
        if (json.detail) detail = json.detail
      } catch {
        // keep status text
      }
      return { ok: false, error: detail }
    }
    return { ok: true, blob: await res.blob() }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}
