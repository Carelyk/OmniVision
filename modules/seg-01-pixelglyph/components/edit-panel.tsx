"use client"

import {
  Eraser,
  Eye,
  Hand,
  Paintbrush,
  Redo2,
  RotateCcw,
  Trash2,
  Undo2,
} from "lucide-react"
import { Button } from "@/modules/shared-core/components/ui/button"
import { SectionTitle, SliderControl } from "./controls"
import type { Messages } from "@/modules/seg-01-pixelglyph/lib/i18n"
import { PALETTE_PRESETS } from "@/modules/seg-01-pixelglyph/lib/presets"
import type { EditTool } from "@/modules/seg-01-pixelglyph/lib/types"
import { cn } from "@/modules/shared-core/lib/utils"

export function EditPanel({
  tool,
  onToolChange,
  brushSize,
  onBrushSizeChange,
  canUndo,
  canRedo,
  hasEdits,
  onUndo,
  onRedo,
  onResetEdits,
  onClearCanvas,
  background,
  foreground,
  onBackgroundChange,
  onForegroundChange,
  activePreset,
  onPreset,
  t,
}: {
  tool: EditTool
  onToolChange: (tool: EditTool) => void
  brushSize: number
  onBrushSizeChange: (size: number) => void
  canUndo: boolean
  canRedo: boolean
  hasEdits: boolean
  onUndo: () => void
  onRedo: () => void
  onResetEdits: () => void
  onClearCanvas: () => void
  background: string
  foreground: string
  onBackgroundChange: (value: string) => void
  onForegroundChange: (value: string) => void
  activePreset: string | null
  onPreset: (background: string, foreground: string, name: string) => void
  t: Messages
}) {
  const tools: Array<{ value: EditTool; label: string; icon: typeof Hand }> = [
    { value: "pan", label: t.toolPan, icon: Hand },
    { value: "add", label: t.toolAdd, icon: Paintbrush },
    { value: "erase", label: t.toolErase, icon: Eraser },
  ];

  return (
    <div className="space-y-5">
      <div>
        <SectionTitle title={t.editTools} />
        <div className="grid grid-cols-3 gap-1.5 rounded-lg border border-border bg-muted/40 p-1.5">
          {tools.map(({ value, label, icon: Icon }) => (
            <button
              key={value}
              type="button"
              onClick={() => onToolChange(value)}
              className={cn(
                "flex flex-col items-center gap-1 rounded-lg px-1 py-2 text-[11px] font-medium transition-colors",
                tool === value
                  ? "bg-background text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="size-4" />
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-3">
        <SliderControl
          label={t.brushSize}
          value={brushSize}
          min={1}
          max={12}
          format={(v) => `${v} ${v > 1 ? t.cells : t.cell}`}
          onChange={onBrushSizeChange}
        />
        <div className="grid grid-cols-2 gap-1.5">
          <Button type="button" variant="outline" size="sm" disabled={!canUndo} onClick={onUndo} className="justify-start gap-2">
            <Undo2 className="size-4" />
            {t.undo}
          </Button>
          <Button type="button" variant="outline" size="sm" disabled={!canRedo} onClick={onRedo} className="justify-start gap-2">
            <Redo2 className="size-4" />
            {t.redo}
          </Button>
          <Button type="button" variant="outline" size="sm" disabled={!hasEdits} onClick={onResetEdits} className="justify-start gap-2">
            <RotateCcw className="size-4" />
            {t.resetEdits}
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={onClearCanvas} className="justify-start gap-2 text-destructive">
            <Trash2 className="size-4" />
            {t.clearCanvas}
          </Button>
        </div>
        <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <Eye className="size-4" />
          {t.panHint}
        </p>
      </div>

      <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-3">
        <SectionTitle title={t.colors} />
        <div className="grid grid-cols-2 gap-2">
          <label className="flex items-center gap-2 rounded-lg border border-border bg-background px-2 py-1.5 text-xs">
            <input
              type="color"
              value={background}
              onChange={(e) => onBackgroundChange(e.target.value)}
              className="size-6 cursor-pointer rounded border border-border bg-transparent p-0"
              aria-label={t.backgroundColor}
            />
            <span className="min-w-0 truncate text-muted-foreground">{t.backgroundShort}</span>
          </label>
          <label className="flex items-center gap-2 rounded-lg border border-border bg-background px-2 py-1.5 text-xs">
            <input
              type="color"
              value={foreground}
              onChange={(e) => onForegroundChange(e.target.value)}
              className="size-6 cursor-pointer rounded border border-border bg-transparent p-0"
              aria-label={t.glyphColor}
            />
            <span className="min-w-0 truncate text-muted-foreground">{t.glyphShort}</span>
          </label>
        </div>
        <div className="space-y-1.5">
          <p className="text-[11px] text-muted-foreground">{t.palettePresets}</p>
          <div className="grid grid-cols-1 gap-1.5">
            {PALETTE_PRESETS.map((preset) => (
              <button
                key={preset.name}
                type="button"
                onClick={() => onPreset(preset.background, preset.foreground, preset.name)}
                className={cn(
                  "flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-xs transition-colors",
                  activePreset === preset.name
                    ? "border-primary bg-primary/10 text-foreground"
                    : "border-border bg-background text-muted-foreground hover:text-foreground",
                )}
              >
                <span>{preset.name}</span>
                <span className="flex items-center gap-1">
                  <span className="size-3.5 rounded-sm border border-border" style={{ backgroundColor: preset.background }} />
                  <span className="size-3.5 rounded-sm border border-border" style={{ backgroundColor: preset.foreground }} />
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
