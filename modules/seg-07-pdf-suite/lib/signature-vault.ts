export interface VaultEntry {
  id: string
  name: string
  dataUrl: string
  createdAt: number
}

const DB_NAME = "omnivision-signature-vault"
const STORE = "signatures"

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "id" })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error("IndexedDB unavailable"))
  })
}

export async function listVault(): Promise<VaultEntry[]> {
  const db = await openDb()
  try {
    return await new Promise<VaultEntry[]>((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly")
      const req = tx.objectStore(STORE).getAll()
      req.onsuccess = () => resolve((req.result as VaultEntry[]).sort((a, b) => b.createdAt - a.createdAt))
      req.onerror = () => reject(req.error ?? new Error("read failed"))
    })
  } finally {
    db.close()
  }
}

export async function saveVaultEntry(entry: Omit<VaultEntry, "id" | "createdAt">): Promise<VaultEntry> {
  const record: VaultEntry = {
    ...entry,
    id: `sig-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: Date.now(),
  }
  const db = await openDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite")
      tx.objectStore(STORE).put(record)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error ?? new Error("write failed"))
    })
    return record
  } finally {
    db.close()
  }
}

export async function deleteVaultEntry(id: string): Promise<void> {
  const db = await openDb()
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite")
      tx.objectStore(STORE).delete(id)
      tx.oncomplete = () => resolve()
      tx.onerror = () => reject(tx.error ?? new Error("delete failed"))
    })
  } finally {
    db.close()
  }
}

export function dataUrlToBytes(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(",", 2)[1] ?? ""
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}
