"use client"

import * as React from "react"
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BoxSelect,
  Circle,
  CircleDot,
  Eraser,
  Eye,
  FlipHorizontal2,
  FlipVertical2,
  Hand,
  PaintBucket,
  Paintbrush,
  Pipette,
  Redo2,
  RotateCcw,
  Slash,
  Square,
  Stamp,
  Trash2,
  Type,
  Undo2,
} from "lucide-react"
import { Button } from "@/modules/shared-core/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/modules/shared-core/components/ui/select"
import { SectionTitle, SliderControl, SwitchControl } from "./controls"
import { LayersPanel } from "./layers-panel"
import { formatMessage, type Messages } from "@/modules/seg-01-pixelglyph/lib/i18n"
import {
  ADD_GLYPH,
  FRAME_STYLE_OPTIONS,
  PALETTE_PRESETS,
  STAMP_GROUPS,
} from "@/modules/seg-01-pixelglyph/lib/presets"
import type {
  EditTool,
  FrameStyle,
  GlyphDocument,
  GlyphMode,
  MirrorAxis,
  ResizeAnchor,
} from "@/modules/seg-01-pixelglyph/lib/types"
import { cn } from "@/modules/shared-core/lib/utils"

const STAMP_GROUP_LABELS = {
  blocksShade: "stampBlocksShade",
  geometricStickers: "stampGeometricStickers",
  boxLines: "stampBoxLines",
  cliSymbols: "stampCliSymbols",
} as const;

export interface EditPanelProps {
  tool: EditTool
  onToolChange: (tool: EditTool) => void
  brushSize: number
  onBrushSizeChange: (size: number) => void
  stampChar: string
  onStampCharChange: (char: string) => void
  mode: GlyphMode
  fillMatchColor: boolean
  onFillMatchColorChange: (value: boolean) => void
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
  paintFgEnabled: boolean
  paintBgEnabled: boolean
  cellFg: string
  cellBg: string
  onPaintFgEnabledChange: (value: boolean) => void
  onPaintBgEnabledChange: (value: boolean) => void
  onCellFgChange: (value: string) => void
  onCellBgChange: (value: string) => void
  gridLines: boolean
  rulers: boolean
  onGridLinesChange: (value: boolean) => void
  onRulersChange: (value: boolean) => void
  mirrorX: boolean
  mirrorY: boolean
  onMirrorXChange: (value: boolean) => void
  onMirrorYChange: (value: boolean) => void
  doc: GlyphDocument | null
  onLayerDocChange: (next: GlyphDocument) => void
  onMirror: (axis: MirrorAxis) => void
  onNudge: (dx: number, dy: number) => void
  onResize: (cols: number, rows: number, anchorX: ResizeAnchor, anchorY: ResizeAnchor) => void
  onWrapFrame: (style: FrameStyle, title: string, label: string) => void
  onNotice: (message: string) => void
  t: Messages
}

export function EditPanel(props: EditPanelProps) {
  const {
    tool,
    onToolChange,
    brushSize,
    onBrushSizeChange,
    stampChar,
    onStampCharChange,
    mode,
    fillMatchColor,
    onFillMatchColorChange,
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
    paintFgEnabled,
    paintBgEnabled,
    cellFg,
    cellBg,
    onPaintFgEnabledChange,
    onPaintBgEnabledChange,
    onCellFgChange,
    onCellBgChange,
    gridLines,
    rulers,
    onGridLinesChange,
    onRulersChange,
    mirrorX,
    mirrorY,
    onMirrorXChange,
    onMirrorYChange,
    doc,
    onLayerDocChange,
    onMirror,
    onNudge,
    onResize,
    onWrapFrame,
    onNotice,
    t,
  } = props;

  const [anchorX, setAnchorX] = React.useState<ResizeAnchor>("start");
  const [anchorY, setAnchorY] = React.useState<ResizeAnchor>("start");
  const [frameStyle, setFrameStyle] = React.useState<FrameStyle>("single");
  const [frameTitle, setFrameTitle] = React.useState("");
  const [frameLabel, setFrameLabel] = React.useState("");
  const docCols = doc?.cols ?? 0;
  const docRows = doc?.rows ?? 0;
  const docSizeKey = `${docCols}x${docRows}`;
  const [resizeDraft, setResizeDraft] = React.useState<{ base: string; cols: number; rows: number }>({
    base: "",
    cols: 0,
    rows: 0,
  });
  const resizeCols = resizeDraft.base === docSizeKey ? resizeDraft.cols : docCols;
  const resizeRows = resizeDraft.base === docSizeKey ? resizeDraft.rows : docRows;
  const setResizeCols = (cols: number) =>
    setResizeDraft({ base: docSizeKey, cols, rows: resizeRows });
  const setResizeRows = (rows: number) =>
    setResizeDraft({ base: docSizeKey, cols: resizeCols, rows });

  const tools: Array<{ value: EditTool; label: string; icon: typeof Hand }> = [
    { value: "pan", label: t.toolPan, icon: Hand },
    { value: "add", label: t.toolAdd, icon: Paintbrush },
    { value: "stamp", label: t.toolStamp, icon: Stamp },
    { value: "erase", label: t.toolErase, icon: Eraser },
    { value: "fill", label: t.toolFill, icon: PaintBucket },
    { value: "text", label: t.toolText, icon: Type },
    { value: "marquee", label: t.toolMarquee, icon: BoxSelect },
    { value: "line", label: t.toolLine, icon: Slash },
    { value: "rect", label: t.toolRect, icon: Square },
    { value: "rect-filled", label: t.toolRectFilled, icon: Square },
    { value: "ellipse", label: t.toolEllipse, icon: Circle },
    { value: "ellipse-filled", label: t.toolEllipseFilled, icon: CircleDot },
    { value: "eyedropper", label: t.toolEyedropper, icon: Pipette },
  ];

  const isShape = tool === "line" || tool === "rect" || tool === "rect-filled" || tool === "ellipse" || tool === "ellipse-filled";
  const toolHint =
    tool === "fill"
      ? t.fillHint
      : tool === "text"
        ? t.textHint
        : tool === "marquee"
          ? t.marqueeHint
          : isShape
            ? t.shapesHint
            : tool === "eyedropper"
              ? t.eyedropperHint
              : tool === "pan"
                ? t.panHint
                : tool === "stamp"
                  ? t.stampHint
                  : formatMessage(t.brushDefaultGlyph, { glyph: ADD_GLYPH[mode] });

  const pickStamp = (char: string) => {
    onStampCharChange(char);
    onToolChange("stamp");
  };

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
              aria-pressed={tool === value}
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
        <p className="mt-2 rounded-lg border border-border bg-muted/30 p-2 text-[11px] leading-relaxed text-muted-foreground">
          {toolHint}
        </p>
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
        {tool === "fill" ? (
          <SwitchControl
            label={t.fillMatchColor}
            checked={fillMatchColor}
            onCheckedChange={onFillMatchColorChange}
          />
        ) : null}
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
        <SectionTitle
          title={t.glyphStamps}
          action={
            <span className="flex items-center gap-1 font-mono text-xs text-foreground">
              <Stamp className="size-3.5" />
              {stampChar}
            </span>
          }
        />
        <p className="text-[11px] leading-relaxed text-muted-foreground">{t.stampHint}</p>
        {STAMP_GROUPS.map((group) => (
          <div key={group.id} className="space-y-1">
            <p className="text-[11px] font-medium text-muted-foreground">{t[STAMP_GROUP_LABELS[group.id as keyof typeof STAMP_GROUP_LABELS]]}</p>
            <div className="grid grid-cols-8 gap-1">
              {group.chars.map((ch) => (
                <button
                  key={`${group.id}-${ch}`}
                  type="button"
                  onClick={() => pickStamp(ch)}
                  aria-label={`Stamp ${ch}`}
                  aria-pressed={tool === "stamp" && stampChar === ch}
                  className={cn(
                    "flex h-7 items-center justify-center rounded-md border font-mono text-sm transition-colors",
                    tool === "stamp" && stampChar === ch
                      ? "border-primary bg-primary/15 text-foreground"
                      : "border-border bg-background text-foreground hover:border-primary/60",
                  )}
                >
                  {ch}
                </button>
              ))}
            </div>
          </div>
        ))}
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

        <div className="space-y-2.5 rounded-lg border border-border bg-background p-2.5">
          <p className="text-xs font-medium text-foreground">{t.cellColors}</p>
          <div className="flex items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-[11px] text-muted-foreground">
              <input
                type="checkbox"
                checked={paintFgEnabled}
                onChange={(e) => onPaintFgEnabledChange(e.target.checked)}
                aria-label={t.applyCellFg}
              />
              {t.cellFg}
            </label>
            <input
              type="color"
              value={cellFg}
              onChange={(e) => onCellFgChange(e.target.value)}
              className="size-6 cursor-pointer rounded border border-border bg-transparent p-0"
              aria-label={t.cellFg}
            />
          </div>
          <div className="flex items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-[11px] text-muted-foreground">
              <input
                type="checkbox"
                checked={paintBgEnabled}
                onChange={(e) => onPaintBgEnabledChange(e.target.checked)}
                aria-label={t.applyCellBg}
              />
              {t.cellBg}
            </label>
            <input
              type="color"
              value={cellBg}
              onChange={(e) => onCellBgChange(e.target.value)}
              className="size-6 cursor-pointer rounded border border-border bg-transparent p-0"
              aria-label={t.cellBg}
            />
          </div>
          <p className="text-[11px] leading-relaxed text-muted-foreground">{t.cellColorHint}</p>
        </div>
      </div>

      <LayersPanel doc={doc} onDocChange={onLayerDocChange} onNotice={onNotice} t={t} />

      <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-3">
        <SectionTitle title={t.editTools} />
        <div className="grid grid-cols-2 gap-1.5">
          <Button type="button" variant="outline" size="sm" onClick={() => onMirror("x")} className="justify-start gap-2">
            <FlipHorizontal2 className="size-4" />
            {t.mirrorX}
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => onMirror("y")} className="justify-start gap-2">
            <FlipVertical2 className="size-4" />
            {t.mirrorY}
          </Button>
          <SwitchControl label={t.mirrorX} checked={mirrorX} onCheckedChange={onMirrorXChange} />
          <SwitchControl label={t.mirrorY} checked={mirrorY} onCheckedChange={onMirrorYChange} />
        </div>
        <p className="text-[11px] leading-relaxed text-muted-foreground">{t.mirrorHint}</p>

        <div className="space-y-1.5">
          <p className="text-xs text-muted-foreground">{t.nudge}</p>
          <div className="grid grid-cols-3 gap-1.5">
            <span />
            <Button type="button" variant="outline" size="sm" onClick={() => onNudge(0, -1)} aria-label={`${t.nudge} ↑`}>
              <ArrowUp className="size-4" />
            </Button>
            <span />
            <Button type="button" variant="outline" size="sm" onClick={() => onNudge(-1, 0)} aria-label={`${t.nudge} ←`}>
              <ArrowLeft className="size-4" />
            </Button>
            <span className="flex items-center justify-center text-[11px] text-muted-foreground">1</span>
            <Button type="button" variant="outline" size="sm" onClick={() => onNudge(1, 0)} aria-label={`${t.nudge} →`}>
              <ArrowRight className="size-4" />
            </Button>
            <span />
            <Button type="button" variant="outline" size="sm" onClick={() => onNudge(0, 1)} aria-label={`${t.nudge} ↓`}>
              <ArrowDown className="size-4" />
            </Button>
            <span />
          </div>
          <p className="text-[11px] leading-relaxed text-muted-foreground">{t.nudgeHint}</p>
        </div>

        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">{t.resizeCanvas}</p>
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1 text-[11px] text-muted-foreground">
              <span>{t.canvasWidth}</span>
              <input
                type="number"
                min={1}
                max={600}
                value={resizeCols}
                onChange={(e) => setResizeCols(Number(e.target.value))}
                className="h-8 w-full rounded-lg border border-border bg-background px-2 font-mono text-xs text-foreground outline-none focus:border-primary"
              />
            </label>
            <label className="space-y-1 text-[11px] text-muted-foreground">
              <span>{t.canvasHeight}</span>
              <input
                type="number"
                min={1}
                max={600}
                value={resizeRows}
                onChange={(e) => setResizeRows(Number(e.target.value))}
                className="h-8 w-full rounded-lg border border-border bg-background px-2 font-mono text-xs text-foreground outline-none focus:border-primary"
              />
            </label>
            <label className="space-y-1 text-[11px] text-muted-foreground">
              <span>{t.anchorH}</span>
              <Select value={anchorX} onValueChange={(value) => value && setAnchorX(value as ResizeAnchor)}>
                <SelectTrigger className="w-full">
                  <SelectValue>
                    {(value: string) =>
                      value === "center" ? t.anchorCenter : value === "end" ? t.anchorEnd : t.anchorStart
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="start">{t.anchorStart}</SelectItem>
                  <SelectItem value="center">{t.anchorCenter}</SelectItem>
                  <SelectItem value="end">{t.anchorEnd}</SelectItem>
                </SelectContent>
              </Select>
            </label>
            <label className="space-y-1 text-[11px] text-muted-foreground">
              <span>{t.anchorV}</span>
              <Select value={anchorY} onValueChange={(value) => value && setAnchorY(value as ResizeAnchor)}>
                <SelectTrigger className="w-full">
                  <SelectValue>
                    {(value: string) =>
                      value === "center" ? t.anchorCenter : value === "end" ? t.anchorEnd : t.anchorStart
                    }
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="start">{t.anchorStart}</SelectItem>
                  <SelectItem value="center">{t.anchorCenter}</SelectItem>
                  <SelectItem value="end">{t.anchorEnd}</SelectItem>
                </SelectContent>
              </Select>
            </label>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-full"
            disabled={!doc}
            onClick={() => onResize(resizeCols, resizeRows, anchorX, anchorY)}
          >
            {t.applyResize}
          </Button>
          <p className="text-[11px] leading-relaxed text-muted-foreground">{t.resizeHint}</p>
        </div>
      </div>

      <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-3">
        <SectionTitle title={t.tuiFrame} />
        <div className="space-y-1.5">
          <label className="text-[11px] text-muted-foreground">{t.frameStyle}</label>
          <Select value={frameStyle} onValueChange={(value) => value && setFrameStyle(value as FrameStyle)}>
            <SelectTrigger className="w-full">
              <SelectValue>
                {(value: string) => {
                  const option = FRAME_STYLE_OPTIONS.find((item) => item.value === value);
                  return option ? `${option.label} ${option.sample}` : "";
                }}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {FRAME_STYLE_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label} {option.sample}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <input
          type="text"
          value={frameTitle}
          onChange={(e) => setFrameTitle(e.target.value)}
          placeholder={t.frameTitlePlaceholder}
          aria-label={t.frameTopTitle}
          className="h-8 w-full rounded-lg border border-border bg-background px-2.5 text-xs text-foreground outline-none placeholder:text-muted-foreground/60 focus:border-primary"
        />
        <input
          type="text"
          value={frameLabel}
          onChange={(e) => setFrameLabel(e.target.value)}
          placeholder={t.frameLabelPlaceholder}
          aria-label={t.frameBottomLabel}
          className="h-8 w-full rounded-lg border border-border bg-background px-2.5 text-xs text-foreground outline-none placeholder:text-muted-foreground/60 focus:border-primary"
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="w-full"
          disabled={!doc}
          onClick={() => onWrapFrame(frameStyle, frameTitle, frameLabel)}
        >
          {t.wrapFrame}
        </Button>
        <p className="text-[11px] leading-relaxed text-muted-foreground">{t.frameHint}</p>
        <div className="grid grid-cols-2 gap-2">
          <SwitchControl label={t.showGridLines} checked={gridLines} onCheckedChange={onGridLinesChange} />
          <SwitchControl label={t.showRulers} checked={rulers} onCheckedChange={onRulersChange} />
        </div>
      </div>
    </div>
  );
}
