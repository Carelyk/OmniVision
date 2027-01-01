export type CatalogToolKind = "library" | "binary" | "browser-package" | "model"
export type CatalogToolStatus = "installed" | "not_installed" | "manual"
export type InstallMethod = "pip" | "manual" | "bundled"

export interface CatalogInstallInfo {
  method: InstallMethod
  command: string
  auto: boolean
  requiresNetwork: boolean
  requiresAdmin: boolean
  large?: boolean
}

export interface CatalogTool {
  id: string
  name: string
  kind: CatalogToolKind
  installed: boolean
  status: CatalogToolStatus
  version: string | null
  sizeBytes: number | null
  detail: string
  runtime: string
  device: string
  source: string
  license: string
  install: CatalogInstallInfo
}

export interface CatalogResponse {
  ok: boolean
  generatedAt: number
  total: number
  installed: number
  autoInstallable: number
  tools: CatalogTool[]
}

export interface InstallJob {
  id: string
  toolId: string
  toolName: string
  status: "running" | "done" | "failed"
  stage: string
  progress: number
  command: string
  log: string[]
  error: string | null
  exitCode: number | null
  startedAt: number
  finishedAt: number | null
  timeoutSeconds?: number
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return "Unknown"
  if (bytes < 1024) return `${bytes} B`
  const units = ["KB", "MB", "GB", "TB"]
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value >= 100 ? value.toFixed(0) : value.toFixed(1)} ${units[unit]}`
}

export function statusLabel(tool: Pick<CatalogTool, "status" | "installed">): string {
  if (tool.installed || tool.status === "installed") return "Installed"
  if (tool.status === "manual") return "Manual install"
  return "Not installed"
}

/** True only when the engine is allowed to start an automatic install for this entry. */
export function canAutoInstall(tool: Pick<CatalogTool, "installed" | "status" | "install">): boolean {
  return !tool.installed && tool.status === "not_installed" && tool.install.auto && tool.install.method === "pip"
}

export function isJobActive(job: Pick<InstallJob, "status"> | null | undefined): boolean {
  return job?.status === "running"
}

/** Validate the catalog payload from the engine; unknown shapes are rejected instead of rendered. */
export function parseCatalog(raw: unknown): CatalogResponse | null {
  if (!raw || typeof raw !== "object") return null
  const obj = raw as Record<string, unknown>
  if (!Array.isArray(obj.tools)) return null
  const tools: CatalogTool[] = []
  for (const entry of obj.tools) {
    if (!entry || typeof entry !== "object") continue
    const t = entry as Record<string, unknown>
    if (typeof t.id !== "string" || typeof t.name !== "string") continue
    const install = (t.install && typeof t.install === "object" ? t.install : {}) as Record<string, unknown>
    const method = install.method === "pip" || install.method === "bundled" ? install.method : "manual"
    const status: CatalogToolStatus = t.status === "installed" || t.status === "manual" ? t.status : "not_installed"
    const kind: CatalogToolKind =
      t.kind === "binary" || t.kind === "browser-package" || t.kind === "model" ? t.kind : "library"
    tools.push({
      id: t.id,
      name: t.name,
      kind,
      installed: t.installed === true,
      status,
      version: typeof t.version === "string" ? t.version : null,
      sizeBytes: typeof t.sizeBytes === "number" && Number.isFinite(t.sizeBytes) ? t.sizeBytes : null,
      detail: typeof t.detail === "string" ? t.detail : "",
      runtime: typeof t.runtime === "string" ? t.runtime : "Unknown",
      device: typeof t.device === "string" ? t.device : "Unknown",
      source: typeof t.source === "string" ? t.source : "",
      license: typeof t.license === "string" ? t.license : "Unknown",
      install: {
        method,
        command: typeof install.command === "string" ? install.command : "",
        auto: install.auto === true,
        requiresNetwork: install.requiresNetwork === true,
        requiresAdmin: install.requiresAdmin === true,
        large: install.large === true,
      },
    })
  }
  return {
    ok: obj.ok === true,
    generatedAt: typeof obj.generatedAt === "number" ? obj.generatedAt : 0,
    total: tools.length,
    installed: tools.filter((tool) => tool.installed).length,
    autoInstallable: tools.filter((tool) => tool.install.auto).length,
    tools,
  }
}

export function parseInstallJob(raw: unknown): InstallJob | null {
  if (!raw || typeof raw !== "object") return null
  const obj = raw as Record<string, unknown>
  const job = (obj.job && typeof obj.job === "object" ? obj.job : obj) as Record<string, unknown>
  if (typeof job.id !== "string" || typeof job.toolId !== "string") return null
  const status = job.status === "done" || job.status === "failed" ? job.status : "running"
  return {
    id: job.id,
    toolId: job.toolId,
    toolName: typeof job.toolName === "string" ? job.toolName : job.toolId,
    status,
    stage: typeof job.stage === "string" ? job.stage : "starting",
    progress: typeof job.progress === "number" && Number.isFinite(job.progress) ? Math.min(1, Math.max(0, job.progress)) : 0,
    command: typeof job.command === "string" ? job.command : "",
    log: Array.isArray(job.log) ? job.log.filter((line): line is string => typeof line === "string").slice(-80) : [],
    error: typeof job.error === "string" ? job.error : null,
    exitCode: typeof job.exitCode === "number" ? job.exitCode : null,
    startedAt: typeof job.startedAt === "number" ? job.startedAt : 0,
    finishedAt: typeof job.finishedAt === "number" ? job.finishedAt : null,
    timeoutSeconds: typeof job.timeoutSeconds === "number" ? job.timeoutSeconds : undefined,
  }
}

export function catalogStats(tools: CatalogTool[]): { installed: number; notInstalled: number; manual: number; total: number } {
  let installed = 0
  let notInstalled = 0
  let manual = 0
  for (const tool of tools) {
    if (tool.installed) installed += 1
    else if (tool.status === "manual") manual += 1
    else notInstalled += 1
  }
  return { installed, notInstalled, manual, total: tools.length }
}
