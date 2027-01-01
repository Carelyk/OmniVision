"use client"

import * as React from "react"
import { Activity, Camera, Command, Cpu, FileArchive, FolderOpen, HardDrive, History, ListChecks, Moon, Save, ScanEye, Search, Sun } from "lucide-react"
import { useTheme } from "next-themes"
import { Button } from "@/modules/shared-core/components/ui/button"
import { SEGMENTS, groupSegments } from "@/modules/shared-core/registry/segments"
import { SEGMENT_ICONS } from "@/modules/shared-core/components/segment-icon"
import { CATALOG, PDF_TOOLS } from "@/modules/shared-core/registry/catalog"
import { useStudio, setStudioState, openPalette, openDrawer, openLive, openPerf } from "@/modules/shared-core/state/studio-store"
import { loadWorkspaceText, saveWorkspaceFile } from "@/modules/shared-core/lib/workspace-io"
import { getBackendHealth } from "@/modules/shared-core/lib/compute-bridge"
import type { BackendHealth } from "@/modules/shared-core/lib/types"
import { cn } from "@/modules/shared-core/lib/utils"

export function TopNavbar() {
  const { resolvedTheme, setTheme } = useTheme()
  const segment = useStudio((s) => s.segment)
  const paletteOpen = useStudio((s) => s.paletteOpen)
  const [health, setHealth] = React.useState<BackendHealth>({ online: false })
  const perfOpen = useStudio((s) => s.perfOpen)
  const fileInputRef = React.useRef<HTMLInputElement | null>(null)

  React.useEffect(() => {
    let alive = true
    const tick = async () => {
      const next = await getBackendHealth(true)
      if (alive) setHealth(next)
    }
    void tick()
    const id = window.setInterval(tick, 9000)
    return () => {
      alive = false
      window.clearInterval(id)
    }
  }, [])

  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border bg-card px-3">
      <div className="flex shrink-0 items-center gap-2">
        <div className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-xs">
          <ScanEye className="size-5" />
        </div>
        <span className="text-sm font-semibold tracking-tight">OmniVision</span>
      </div>

      <nav
        className="ml-2 flex min-w-0 flex-1 items-center gap-1 overflow-x-auto rounded-xl border border-border bg-muted/40 p-1"
        aria-label="Segments"
      >
        {groupSegments(SEGMENTS).map((group, groupIndex) => (
          <React.Fragment key={group.id}>
            {groupIndex > 0 ? (
              <span
                className="mx-1 h-5 w-px shrink-0 bg-border"
                role="separator"
                aria-label={`${group.label} group starts`}
                title={group.label}
              />
            ) : null}
            <div className="flex shrink-0 items-center gap-1" role="group" aria-label={group.label}>
              {group.segments.map((seg) => {
                const Icon = SEGMENT_ICONS[seg.id]
                return (
                  <button
                    key={seg.id}
                    type="button"
                    onClick={() => setStudioState({ segment: seg.id })}
                    className={cn(
                      "flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1 text-[11px] font-medium transition-colors",
                      segment === seg.id ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                    )}
                    title={`${group.label}: ${seg.blurb}`}
                  >
                    <Icon className="size-4" />
                    {seg.short}
                  </button>
                )
              })}
            </div>
          </React.Fragment>
        ))}
      </nav>

      <button
        type="button"
        onClick={() => openPalette(!paletteOpen)}
        className="flex h-8 shrink-0 items-center gap-2 rounded-lg border border-border bg-muted/40 px-2 text-xs text-muted-foreground transition-colors hover:text-foreground"
        aria-label="Open command palette"
        title="Command palette (Ctrl+K)"
      >
        <Search className="size-4" />
        <span className="hidden lg:inline">Search {CATALOG.length} topics, {PDF_TOOLS.length} PDF tools</span>
        <span className="lg:hidden">Search</span>
        <span className="ml-1 hidden items-center gap-0.5 rounded border border-border bg-background px-1 py-0.5 text-[10px] md:flex">
          <Command className="size-3" />K
        </span>
      </button>

      <Button type="button" variant="ghost" size="icon-sm" onClick={() => openDrawer("provenance")} aria-label="Asset provenance" title="Asset provenance: history, lineage, replay and export">
        <History className="size-4" />
      </Button>
      <Button type="button" variant="ghost" size="icon-sm" onClick={() => openDrawer("recipes")} aria-label="Recipe macros and batch queue" title="Recipe macros & batch queue">
        <ListChecks className="size-4" />
      </Button>
      <Button type="button" variant="ghost" size="icon-sm" onClick={() => openDrawer("pack")} aria-label="Asset pack generator" title="Instant asset pack ZIP">
        <FileArchive className="size-4" />
      </Button>
      <Button type="button" variant="ghost" size="icon-sm" onClick={() => openLive(true)} aria-label="Live Capture" title="Live capture: webcam or screen into glyph / motion">
        <Camera className="size-4" />
      </Button>
      <Button type="button" variant="ghost" size="icon-sm" onClick={() => openDrawer("vault")} aria-label="Obsidian Vault Bridge" title="Obsidian Vault Bridge">
        <HardDrive className="size-4" />
      </Button>

      <input
        ref={fileInputRef}
        type="file"
        accept=".omnivision,application/json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ""
          if (file) void file.text().then((text) => loadWorkspaceText(text))
        }}
      />
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        onClick={() => void saveWorkspaceFile()}
        aria-label="Save workspace"
        title="Save .omnivision workspace (tray, recipes, undo stacks)"
      >
        <Save className="size-4" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        onClick={() => fileInputRef.current?.click()}
        aria-label="Open workspace"
        title="Open .omnivision workspace"
      >
        <FolderOpen className="size-4" />
      </Button>
      <Button
        type="button"
        variant={perfOpen ? "default" : "ghost"}
        size="icon-sm"
        onClick={() => openPerf(!perfOpen)}
        aria-label="Performance Profiler"
        title="Performance Profiler HUD (FPS, filter latency, compute tier)"
      >
        <Activity className="size-4" />
      </Button>

      <span
        className={cn(
          "inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] font-medium",
          health.online
            ? "border-primary/40 bg-primary/10 text-foreground"
            : "border-border bg-muted/40 text-muted-foreground",
        )}
        title={health.online ? `Python ${health.python ?? ""}` : health.error ?? "Python compute offline"}
      >
        <Cpu className="size-3.5" />
        {health.online ? "Local Engine: Python" : "Local Engine: Browser"}
      </span>

      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
        aria-label="Toggle theme"
        title="Toggle theme"
      >
        <Sun className="hidden size-4 dark:block" />
        <Moon className="block size-4 dark:hidden" />
      </Button>
    </header>
  )
}
