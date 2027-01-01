"use client"

import * as React from "react"
import { CheckCircle2, Clock, Download, Package, RefreshCw, XCircle } from "lucide-react"
import { Button } from "@/modules/shared-core/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/modules/shared-core/components/ui/dialog"
import { COMPUTE_BASE, computePost } from "@/modules/shared-core/lib/compute-bridge"
import { showToast } from "@/modules/shared-core/state/studio-store"
import {
  canAutoInstall,
  catalogStats,
  formatBytes,
  isJobActive,
  parseCatalog,
  parseInstallJob,
  statusLabel,
  type CatalogResponse,
  type CatalogTool,
  type InstallJob,
} from "@/modules/shared-core/lib/tool-catalog"
import { cn } from "@/modules/shared-core/lib/utils"

function statusTone(tool: CatalogTool): string {
  if (tool.installed) return "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
  if (tool.status === "manual") return "border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400"
  return "border-border bg-muted/40 text-muted-foreground"
}

function kindLabel(kind: CatalogTool["kind"]): string {
  switch (kind) {
    case "browser-package":
      return "browser pkg"
    case "library":
      return "library"
    case "binary":
      return "binary"
    default:
      return kind
  }
}

export function ModelManager() {
  const [catalog, setCatalog] = React.useState<CatalogResponse | null>(null)
  const [loading, setLoading] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [pending, setPending] = React.useState<CatalogTool | null>(null)
  const [confirmBusy, setConfirmBusy] = React.useState(false)
  const [confirmError, setConfirmError] = React.useState<string | null>(null)
  const [jobs, setJobs] = React.useState<Record<string, InstallJob>>({})
  const jobsRef = React.useRef<Record<string, InstallJob>>({})
  React.useEffect(() => {
    jobsRef.current = jobs
  }, [jobs])

  const refreshCatalog = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(`${COMPUTE_BASE}/api/tools/catalog`, { signal: AbortSignal.timeout(30000) })
      if (!res.ok) throw new Error(`Catalog request returned HTTP ${res.status}`)
      const parsed = parseCatalog(await res.json())
      if (!parsed) throw new Error("Catalog response had an unexpected shape")
      setCatalog(parsed)
    } catch (err) {
      setCatalog(null)
      setError(err instanceof Error ? err.message : "Catalog request failed")
    } finally {
      setLoading(false)
    }
  }, [])

  React.useEffect(() => {
    const id = window.setTimeout(() => void refreshCatalog(), 0)
    return () => window.clearTimeout(id)
  }, [refreshCatalog])

  const activeKey = React.useMemo(
    () =>
      Object.values(jobs)
        .filter((job) => isJobActive(job))
        .map((job) => job.id)
        .sort()
        .join(","),
    [jobs],
  )

  React.useEffect(() => {
    if (!activeKey) return
    const ids = activeKey.split(",")
    const poll = async () => {
      for (const id of ids) {
        try {
          const res = await fetch(`${COMPUTE_BASE}/api/tools/install/${id}`, { signal: AbortSignal.timeout(8000) })
          if (!res.ok) continue
          const job = parseInstallJob(await res.json())
          if (!job) continue
          const previous = jobsRef.current[job.toolId]
          const justFinished = job.status !== "running" && (!previous || previous.id !== job.id || previous.status === "running")
          setJobs((prev) => {
            const before = prev[job.toolId]
            if (before && before.id === job.id && before.status !== "running" && job.status !== "running") return prev
            return { ...prev, [job.toolId]: job }
          })
          if (justFinished) {
            showToast(
              job.status === "done"
                ? `${job.toolName} installed.`
                : `${job.toolName} install failed: ${job.error ?? "unknown error"}`,
            )
            void refreshCatalog()
          }
        } catch {
          // transient poll failure; try again on the next tick
        }
      }
    }
    const timer = window.setInterval(() => void poll(), 700)
    return () => window.clearInterval(timer)
  }, [activeKey, refreshCatalog])

  const openConfirm = (tool: CatalogTool) => {
    setConfirmError(null)
    setPending(tool)
  }

  const startInstall = async () => {
    if (!pending) return
    setConfirmBusy(true)
    setConfirmError(null)
    const res = await computePost<{ ok?: boolean; job?: unknown }>("/api/tools/install", { id: pending.id, confirm: true })
    if (!res.ok) {
      setConfirmError(res.error)
      setConfirmBusy(false)
      return
    }
    const job = parseInstallJob(res.data)
    if (!job) {
      setConfirmError("Engine returned an unexpected job payload.")
      setConfirmBusy(false)
      return
    }
    setJobs((prev) => ({ ...prev, [pending.id]: job }))
    showToast(`Install started for ${pending.name}: ${job.command || pending.install.command}`)
    setPending(null)
    setConfirmBusy(false)
  }

  const stats = catalog ? catalogStats(catalog.tools) : null

  return (
    <section className="rounded-xl border border-border bg-card p-3" data-testid="model-manager">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <Package className="size-4 text-primary" />
        <div className="min-w-0">
          <div className="text-xs font-semibold">Local Model &amp; Dependency Manager</div>
          <div className="text-[10px] text-muted-foreground">
            Real probes against the engine interpreter, PATH and node_modules. Sizes are measured on disk; unknown sizes stay unknown.
          </div>
        </div>
        {stats ? (
          <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted/30 px-2 py-0.5 font-mono text-[10px] text-muted-foreground" data-testid="catalog-stats">
            {stats.installed} installed | {stats.manual} manual | {stats.notInstalled} installable
          </span>
        ) : null}
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="ml-auto h-7 gap-1.5 text-[11px]"
          onClick={() => void refreshCatalog()}
          disabled={loading}
          data-testid="catalog-refresh"
        >
          <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
          Refresh catalog
        </Button>
      </div>

      {error ? (
        <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-[11px] text-destructive" data-testid="catalog-error">
          {error}. The catalog is served by the Python engine on 127.0.0.1:23005.
        </div>
      ) : null}

      {!catalog && !error && loading ? (
        <div className="px-1 py-3 text-[11px] text-muted-foreground">Probing installed tools and packages...</div>
      ) : null}

      {catalog ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] border-collapse text-left text-[11px]" data-testid="catalog-table">
            <thead>
              <tr className="border-b border-border text-[10px] uppercase tracking-wide text-muted-foreground">
                <th className="py-1.5 pr-2 font-medium">Tool / model</th>
                <th className="py-1.5 pr-2 font-medium">Version</th>
                <th className="py-1.5 pr-2 font-medium">Size</th>
                <th className="py-1.5 pr-2 font-medium">Runtime &amp; device</th>
                <th className="py-1.5 pr-2 font-medium">Source</th>
                <th className="py-1.5 pr-2 font-medium">License</th>
                <th className="py-1.5 pr-2 font-medium">Status</th>
                <th className="py-1.5 font-medium">Action</th>
              </tr>
            </thead>
            <tbody>
              {catalog.tools.map((tool) => {
                const job = jobs[tool.id]
                const active = isJobActive(job)
                const failed = job?.status === "failed"
                return (
                  <tr key={tool.id} className="border-b border-border/60 align-top" data-testid={`catalog-row-${tool.id}`} data-status={tool.status}>
                    <td className="py-2 pr-2">
                      <div className="font-semibold text-foreground">{tool.name}</div>
                      <div className="text-[10px] text-muted-foreground">
                        {kindLabel(tool.kind)} | <span className="font-mono">{tool.id}</span>
                      </div>
                      <div className="mt-0.5 max-w-[260px] text-[10px] text-muted-foreground" title={tool.detail}>
                        {tool.detail}
                      </div>
                    </td>
                    <td className="py-2 pr-2 font-mono text-[10px]">{tool.version ?? "Not detected"}</td>
                    <td className="py-2 pr-2 font-mono text-[10px]" data-testid={`catalog-size-${tool.id}`}>
                      {formatBytes(tool.sizeBytes)}
                    </td>
                    <td className="max-w-[200px] py-2 pr-2 text-[10px] text-muted-foreground">
                      <div>{tool.runtime}</div>
                      <div>{tool.device}</div>
                    </td>
                    <td className="max-w-[160px] py-2 pr-2 text-[10px]">
                      <span className="break-all text-muted-foreground">{tool.source}</span>
                    </td>
                    <td className="max-w-[120px] py-2 pr-2 text-[10px] text-muted-foreground">{tool.license}</td>
                    <td className="py-2 pr-2">
                      <span className={cn("inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-medium", statusTone(tool))}>
                        {tool.installed ? <CheckCircle2 className="size-3" /> : tool.status === "manual" ? <Clock className="size-3" /> : <XCircle className="size-3" />}
                        {statusLabel(tool)}
                      </span>
                    </td>
                    <td className="min-w-[220px] py-2">
                      {tool.installed ? (
                        <span className="text-[10px] text-muted-foreground">Ready to use</span>
                      ) : canAutoInstall(tool) ? (
                        <div className="space-y-1">
                          <Button
                            type="button"
                            size="xs"
                            className="h-6 gap-1 text-[10px]"
                            disabled={active}
                            onClick={() => openConfirm(tool)}
                            data-testid={`catalog-install-${tool.id}`}
                          >
                            <Download className="size-3" />
                            {active ? "Installing..." : failed ? "Retry install" : "Install..."}
                          </Button>
                          {job ? (
                            <div className="space-y-1" data-testid={`catalog-job-${tool.id}`}>
                              <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                                <div
                                  className={cn(
                                    "h-full rounded-full transition-all",
                                    job.status === "failed" ? "bg-destructive" : job.status === "done" ? "bg-emerald-500" : "bg-primary",
                                  )}
                                  style={{ width: `${Math.round(job.progress * 100)}%` }}
                                />
                              </div>
                              <div className="font-mono text-[9px] text-muted-foreground">
                                {job.status} | {job.stage} | {Math.round(job.progress * 100)}%
                              </div>
                              {job.error ? (
                                <div className="rounded border border-destructive/40 bg-destructive/10 px-1.5 py-1 text-[10px] text-destructive">
                                  {job.error}
                                </div>
                              ) : null}
                              {job.log.length > 0 ? (
                                <div className="max-h-[70px] overflow-y-auto rounded border border-border bg-background p-1 font-mono text-[9px] text-muted-foreground">
                                  {job.log.slice(-6).map((line, index) => (
                                    <div key={index} className="truncate" title={line}>
                                      {line}
                                    </div>
                                  ))}
                                </div>
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                      ) : (
                        <div className="space-y-1">
                          <div className="text-[10px] text-muted-foreground">
                            {tool.install.method === "bundled" ? "Bundled with the app; install manually with npm" : "User action required; no automatic install"}
                          </div>
                          {tool.install.command ? (
                            <code className="block break-all rounded border border-border bg-muted/30 px-1.5 py-0.5 font-mono text-[9px] text-muted-foreground">
                              {tool.install.command}
                            </code>
                          ) : null}
                        </div>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : null}

      <Dialog
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open && !confirmBusy) setPending(null)
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Install {pending?.name}?</DialogTitle>
            <DialogDescription>
              This starts a real installation on your machine using the engine interpreter. Review the command and requirements first.
            </DialogDescription>
          </DialogHeader>
          {pending ? (
            <div className="space-y-2 text-[11px]">
              <div className="rounded-md border border-border bg-muted/30 p-2">
                <div className="text-[10px] uppercase tracking-wide text-muted-foreground">Command</div>
                <code className="mt-1 block break-all font-mono text-[10px]" data-testid="install-confirm-command">
                  {pending.install.command}
                </code>
              </div>
              <ul className="space-y-1 text-muted-foreground">
                <li>Source: {pending.source}</li>
                <li>Runtime: {pending.runtime}</li>
                <li>Device: {pending.device}</li>
                <li>License: {pending.license}</li>
                <li>Size before install: {formatBytes(pending.sizeBytes)} (measured again after install)</li>
                <li>Network access: {pending.install.requiresNetwork ? "required (pip downloads packages)" : "not required"}</li>
                <li>Administrator rights: {pending.install.requiresAdmin ? "required" : "not required"}</li>
                {pending.install.large ? <li className="text-amber-600 dark:text-amber-400">This package is large and may take several minutes to download.</li> : null}
              </ul>
              {confirmError ? (
                <div className="rounded-md border border-destructive/40 bg-destructive/10 px-2 py-1.5 text-[11px] text-destructive" data-testid="install-confirm-error">
                  {confirmError}
                </div>
              ) : null}
            </div>
          ) : null}
          <DialogFooter>
            <Button type="button" size="sm" variant="outline" onClick={() => setPending(null)} disabled={confirmBusy}>
              Cancel
            </Button>
            <Button type="button" size="sm" onClick={() => void startInstall()} disabled={confirmBusy} data-testid="install-confirm-start">
              <Download className="size-3.5" />
              {confirmBusy ? "Starting..." : "Install now"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}
