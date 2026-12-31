"use client"

import * as React from "react"
import { X } from "lucide-react"
import { Button } from "@/modules/shared-core/components/ui/button"
import { openCodeExport, showToast, useStudio } from "@/modules/shared-core/state/studio-store"
import { buildCodeBlocks } from "@/modules/shared-core/lib/code-export"

export function CodeExporterHost() {
  const payload = useStudio((s) => s.codeExport)

  const blocks = React.useMemo(
    () => (payload ? buildCodeBlocks({ segment: payload.segment, ops: payload.ops.map((o) => ({ op: o.op, params: o.params })) }) : []),
    [payload],
  )

  if (!payload) return null

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/70 p-4 backdrop-blur-xs" onClick={() => openCodeExport(null)}>
      <div className="flex max-h-[80vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-border bg-card shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-border px-3 py-2">
          <span className="text-sm font-semibold">Code &amp; CLI Exporter</span>
          <Button type="button" size="icon-sm" variant="ghost" onClick={() => openCodeExport(null)} aria-label="Close code exporter">
            <X className="size-4" />
          </Button>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
          {payload.ops.length === 0 ? (
            <div className="text-xs text-muted-foreground">Apply at least one operation to generate a reproducible script.</div>
          ) : (
            blocks.map((block) => (
              <div key={block.target}>
                <div className="mb-1 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  {block.label}
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-6 text-[10px]"
                    onClick={() => {
                      void navigator.clipboard.writeText(block.source)
                      showToast(`${block.label} copied.`)
                    }}
                  >
                    Copy
                  </Button>
                </div>
                <pre className="overflow-x-auto rounded-lg border border-border bg-background p-2 text-[11px] leading-4">
                  <code>{block.source}</code>
                </pre>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
