"use client"

import * as React from "react"
import { CornerDownLeft, Search } from "lucide-react"
import { CATALOG, PDF_TOOLS } from "@/modules/shared-core/registry/catalog"
import { SEGMENTS, SEGMENT_BY_ID } from "@/modules/shared-core/registry/segments"
import { openPalette, setStudioState, useStudio } from "@/modules/shared-core/state/studio-store"

interface PaletteItem {
  id: string
  label: string
  hint: string
  run: () => void
}

export function CommandPalette() {
  const open = useStudio((s) => s.paletteOpen)
  const [query, setQuery] = React.useState("")
  const [active, setActive] = React.useState(0)
  const inputRef = React.useRef<HTMLInputElement | null>(null)

  const items = React.useMemo<PaletteItem[]>(() => {
    const segItems: PaletteItem[] = SEGMENTS.map((seg) => ({
      id: `seg:${seg.id}`,
      label: seg.label,
      hint: seg.blurb,
      run: () => setStudioState({ segment: seg.id }),
    }))
    const topicItems: PaletteItem[] = CATALOG.map((entry) => ({
      id: `topic:${entry.id}`,
      label: entry.topic,
      hint: `${SEGMENT_BY_ID[entry.segment].short} · ${entry.op ?? ""}`,
      run: () => setStudioState({ segment: entry.segment }),
    }))
    return [...segItems, ...topicItems]
  }, [])

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return items.slice(0, 40)
    return items
      .filter((item) => `${item.label} ${item.hint}`.toLowerCase().includes(q))
      .slice(0, 60)
  }, [items, query])

  React.useEffect(() => {
    if (!open) return
    const id = window.setTimeout(() => {
      setQuery("")
      setActive(0)
      inputRef.current?.focus()
    }, 20)
    return () => window.clearTimeout(id)
  }, [open])

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        openPalette(!open)
        return
      }
      if (!open) return
      if (e.key === "Escape") {
        openPalette(false)
      } else if (e.key === "ArrowDown") {
        e.preventDefault()
        setActive((a) => Math.min(filtered.length - 1, a + 1))
      } else if (e.key === "ArrowUp") {
        e.preventDefault()
        setActive((a) => Math.max(0, a - 1))
      } else if (e.key === "Enter") {
        e.preventDefault()
        const item = filtered[active]
        if (item) {
          item.run()
          openPalette(false)
        }
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open, filtered, active])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-background/70 px-4 pt-24 backdrop-blur-xs" onClick={() => openPalette(false)}>
      <div
        className="flex max-h-[70vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-border bg-card shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-border px-3 py-2">
          <Search className="size-4 text-muted-foreground" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setActive(0)
            }}
            placeholder={`Search ${CATALOG.length} topics and ${PDF_TOOLS.length} PDF tools...`}
            className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            aria-label="Command palette query"
          />
          <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">Esc</kbd>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <div className="px-3 py-6 text-center text-xs text-muted-foreground">No matching topics.</div>
          ) : (
            filtered.map((item, index) => (
              <button
                key={item.id}
                type="button"
                onMouseEnter={() => setActive(index)}
                onClick={() => {
                  item.run()
                  openPalette(false)
                }}
                className={`flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors ${
                  index === active ? "bg-primary/15 text-foreground" : "text-muted-foreground hover:bg-muted/50"
                }`}
              >
                <span className="truncate font-medium text-foreground">{item.label}</span>
                <span className="flex shrink-0 items-center gap-1.5 text-[10px] text-muted-foreground">
                  {item.hint}
                  {index === active ? <CornerDownLeft className="size-3" /> : null}
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
