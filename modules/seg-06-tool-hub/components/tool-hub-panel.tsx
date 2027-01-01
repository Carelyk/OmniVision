"use client"

import * as React from "react"
import { CheckCircle2, Cpu, FolderOpen, Play, RefreshCw, Square, XCircle } from "lucide-react"
import { Button } from "@/modules/shared-core/components/ui/button"
import { Input } from "@/modules/shared-core/components/ui/input"
import { computePost, getBackendHealth } from "@/modules/shared-core/lib/compute-bridge"
import { useStudio, showToast } from "@/modules/shared-core/state/studio-store"
import { SegmentBadge } from "@/modules/shared-core/components/segment-icon"
import { ScriptEditor } from "@/modules/seg-06-tool-hub/components/script-editor"
import { ModelManager } from "@/modules/seg-06-tool-hub/components/model-manager"
import { cn } from "@/modules/shared-core/lib/utils"

interface ToolRow {
  name: string
  available: boolean
  optional?: boolean
  status?: "ready" | "not_installed"
  detail: string
  install?: string
}

interface WatchRow {
  folder: string
  running: boolean
  processed: number
}

export function ToolHubPanel() {
  const recipes = useStudio((s) => s.recipes)
  const [tools, setTools] = React.useState<ToolRow[]>([])
  const [online, setOnline] = React.useState<boolean | null>(null)
  const [loading, setLoading] = React.useState(false)
  const [folder, setFolder] = React.useState("")
  const [interval, setIntervalSec] = React.useState(5)
  const [recipeId, setRecipeId] = React.useState("")
  const [watchers, setWatchers] = React.useState<WatchRow[]>([])
  const [error, setError] = React.useState<string | null>(null)

  const refresh = React.useCallback(async () => {
    setLoading(true)
    setError(null)
    const health = await getBackendHealth(true)
    setOnline(health.online)
    if (!health.online) {
      setTools([])
      setError(health.error ?? "Python compute engine offline")
      setLoading(false)
      return
    }
    try {
      const inspectRes = await fetch("http://127.0.0.1:23005/api/tools/inspect")
      if (inspectRes.ok) {
        const body = (await inspectRes.json()) as { tools?: ToolRow[] }
        setTools(body.tools ?? [])
      } else {
        setError(`Inspect failed with HTTP ${inspectRes.status}`)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Inspect request failed")
    }
    const status = await fetch("http://127.0.0.1:23005/api/tools/watch/status").then((r) => r.json()).catch(() => null)
    if (status?.watchers) setWatchers(status.watchers)
    setLoading(false)
  }, [])

  React.useEffect(() => {
    const id = window.setTimeout(() => void refresh(), 0)
    return () => window.clearTimeout(id)
  }, [refresh])

  const startWatcher = async () => {
    if (!folder.trim()) return
    const recipe = recipes.find((r) => r.id === recipeId)
    const res = await computePost<{ status: string }>("/api/tools/watch/start", {
      folder: folder.trim(),
      recipe: recipe ?? { name: "raw-copy", steps: [] },
      interval,
    })
    if (!res.ok) {
      showToast(res.error)
      return
    }
    showToast(`Watch folder ${res.data.status}.`)
    void refresh()
  }

  const stopWatcher = async (target: string) => {
    const res = await computePost<{ status: string }>("/api/tools/watch/stop", { folder: target })
    if (res.ok) {
      showToast(`Watcher ${res.data.status}.`)
      void refresh()
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-border bg-card px-3">
        <SegmentBadge segment="seg-06-tool-hub" />
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold tracking-tight">12-Tool Hub</div>
          <div className="truncate text-[10px] text-muted-foreground">Live environment inspector, launcher status and Watch Folder daemon</div>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-medium",
              online ? "border-primary/40 bg-primary/10" : "border-border bg-muted/40 text-muted-foreground",
            )}
          >
            <Cpu className="size-3.5" />
            {online === null ? "Checking..." : online ? "Python engine online 127.0.0.1:23005" : "Python engine offline"}
          </span>
          <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={() => void refresh()} disabled={loading}>
            <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
            Refresh
          </Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {error ? (
          <div className="mb-3 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {error}. Start the compute engine with <code className="font-mono">python backend/main.py</code> from the repository root.
          </div>
        ) : null}

        <div className="mb-4">
          <ModelManager />
        </div>

        <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
          {tools.map((tool) => (
            <div key={tool.name} className="flex min-w-0 items-start gap-2 rounded-xl border border-border bg-card p-2.5">
              {tool.available ? (
                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" />
              ) : (
                <XCircle className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <div className="truncate text-xs font-semibold">{tool.name}</div>
                  <span
                    className={cn(
                      "ml-auto shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide",
                      tool.available
                        ? "bg-primary/15 text-foreground"
                        : tool.optional
                          ? "bg-muted text-muted-foreground"
                          : "bg-destructive/10 text-destructive",
                    )}
                  >
                    {tool.available ? "READY" : tool.optional ? "OPTIONAL / NOT INSTALLED" : "NOT INSTALLED"}
                  </span>
                </div>
                <div className="mt-1 truncate text-[10px] text-muted-foreground" title={tool.detail}>
                  {tool.detail}
                </div>
                {!tool.available && tool.install ? (
                  <code className="mt-1 block truncate rounded-md border border-border bg-muted/30 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground" title={tool.install}>
                    {tool.install}
                  </code>
                ) : null}
              </div>
            </div>
          ))}
          {!loading && online && tools.length === 0 ? (
            <div className="text-xs text-muted-foreground">No tool records returned by the engine.</div>
          ) : null}
        </div>

        <div className="mt-4">
          <ScriptEditor />
        </div>

        <div className="mt-4 rounded-xl border border-border bg-card p-3">
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold">
            <FolderOpen className="size-4" />
            Watch Folder Auto-Processor
          </div>
          <div className="grid gap-2 md:grid-cols-[minmax(0,1fr)_180px_110px_auto]">
            <Input
              value={folder}
              onChange={(e) => setFolder(e.target.value)}
              placeholder="C:\\path\\to\\watch"
              className="h-8 text-xs"
            />
            <select
              value={recipeId}
              onChange={(e) => setRecipeId(e.target.value)}
              className="h-8 rounded-md border border-border bg-background px-2 text-xs"
            >
              <option value="">Recipe: copy-only</option>
              {recipes.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.steps.length} steps)
                </option>
              ))}
            </select>
            <Input
              type="number"
              min={1}
              max={120}
              value={interval}
              onChange={(e) => setIntervalSec(Number(e.target.value) || 5)}
              className="h-8 text-xs"
            />
            <Button type="button" size="sm" className="gap-1.5" disabled={!online || !folder.trim()} onClick={() => void startWatcher()}>
              <Play className="size-3.5" />
              Start
            </Button>
          </div>
          <p className="mt-2 text-[10px] text-muted-foreground">
            The daemon copies new files from the watched folder into its <code className="font-mono">_out</code> subfolder and records each processed entry. It does not delete or move source files.
          </p>
          {watchers.length ? (
            <div className="mt-2 space-y-1">
              {watchers.map((w) => (
                <div key={w.folder} className="flex items-center gap-2 rounded-md border border-border bg-muted/20 px-2 py-1 text-[11px]">
                  <span className="truncate font-mono">{w.folder}</span>
                  <span className="ml-auto shrink-0 text-muted-foreground">{w.processed} processed</span>
                  <Button type="button" size="sm" variant="outline" className="h-6 gap-1 text-[10px]" disabled={!online} onClick={() => void stopWatcher(w.folder)}>
                    <Square className="size-3" />
                    Stop
                  </Button>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}
