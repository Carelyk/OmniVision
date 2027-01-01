"use client"

import { RotateCcw } from "lucide-react"
import { SectionTitle, SegmentedControl, SliderControl, SwitchControl } from "./controls"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/modules/shared-core/components/ui/select"
import { formatMessage, type Messages } from "@/modules/seg-01-pixelglyph/lib/i18n"
import { cellAspect, FONT_OPTIONS, GLYPH_RAMPS } from "@/modules/seg-01-pixelglyph/lib/presets"
import type { DitherMode, FontOption, GlyphMode, GlyphSettings } from "@/modules/seg-01-pixelglyph/lib/types"
import { cn } from "@/modules/shared-core/lib/utils"

export function GlyphPanel({
  settings,
  onChange,
  onReset,
  t,
}: {
  settings: GlyphSettings
  onChange: (next: GlyphSettings) => void
  onReset: () => void
  t: Messages
}) {
  const patch = (partial: Partial<GlyphSettings>) => onChange({ ...settings, ...partial });
  const aspect = cellAspect(settings.mode);
  const isBraille = settings.mode === "braille";
  const isBlocks = settings.mode === "blocks";
  const isBoxLine = settings.mode === "boxline";
  const supportsCustomRamp =
    settings.mode === "letters" || settings.mode === "numbers" || settings.mode === "symbols";

  const ditherOptions: Array<{ value: DitherMode; label: string }> = [
    { value: "manual", label: t.ditherManual },
    { value: "otsu", label: t.ditherOtsu },
    { value: "floyd-steinberg", label: t.ditherFloyd },
    { value: "atkinson", label: t.ditherAtkinson },
    { value: "bayer4", label: t.ditherBayer4 },
    { value: "bayer8", label: t.ditherBayer8 },
    { value: "stucki", label: t.ditherStucki },
  ];

  const modeOptions: Array<{ value: GlyphMode; label: string }> = [
    { value: "braille", label: t.modeBraille },
    { value: "blocks", label: t.modeBlocks },
    { value: "boxline", label: t.modeBoxLine },
    { value: "letters", label: t.modeLetters },
    { value: "numbers", label: t.modeNumbers },
    { value: "symbols", label: t.modeSymbols },
  ];

  const engineNote = isBraille
    ? t.engineBrailleNote
    : isBlocks
      ? t.engineBlocksNote
      : isBoxLine
        ? t.engineBoxLineNote
        : t.engineAsciiNote;
  const cellLabel = isBraille || isBlocks ? t.cellBraille : t.cellMono;

  return (
    <div className="space-y-5">
      <div>
        <SectionTitle
          title={t.glyphMode}
          action={
            <button
              type="button"
              onClick={onReset}
              className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground"
            >
              <RotateCcw className="size-4" />
              {t.reset}
            </button>
          }
        />
        <SegmentedControl<GlyphMode>
          value={settings.mode}
          onChange={(mode) => patch({ mode })}
          options={modeOptions}
          className="grid-cols-3 rounded-xl"
        />
      </div>

      <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-3">
        <SectionTitle title={t.gridAspect} />
        <SliderControl
          label={t.characterWidth}
          value={settings.charWidth}
          min={30}
          max={260}
          onChange={(charWidth) => patch({ charWidth })}
        />
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          {formatMessage(t.aspectAutoHint, { cell: cellLabel, aspect: aspect.toFixed(1) })}
        </p>
        <SliderControl
          label={t.aspectFineTune}
          value={settings.aspectFineTune}
          min={0.5}
          max={2}
          step={0.05}
          format={(v) => `${v.toFixed(2)}x`}
          onChange={(aspectFineTune) => patch({ aspectFineTune })}
        />
      </div>

      <div className="space-y-3">
        <SectionTitle title={t.quantizationDithering} />
        {isBraille || isBlocks ? (
          <>
            <div className="space-y-1.5">
              <label className="text-xs text-muted-foreground">{t.algorithm}</label>
              <Select
                value={settings.dither}
                onValueChange={(dither) => {
                  if (dither) patch({ dither: dither as DitherMode });
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue>
                    {(value: string) => ditherOptions.find((option) => option.value === value)?.label ?? ""}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {ditherOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {settings.dither === "otsu" ? (
              <p className="text-[11px] text-muted-foreground">{t.otsuHint}</p>
            ) : isBlocks && settings.dither === "manual" ? (
              <>
                <SliderControl
                  label={t.backgroundCutoff}
                  value={settings.asciiCutoff}
                  min={0}
                  max={140}
                  onChange={(asciiCutoff) => patch({ asciiCutoff })}
                />
                <p className="text-[11px] leading-relaxed text-muted-foreground">{t.blocksDitherHint}</p>
              </>
            ) : (
              <SliderControl
                label={t.threshold}
                value={settings.threshold}
                min={0}
                max={255}
                onChange={(threshold) => patch({ threshold })}
              />
            )}
            {isBlocks ? <p className="text-[11px] leading-relaxed text-muted-foreground">{t.blocksHint}</p> : null}
          </>
        ) : isBoxLine ? (
          <>
            <SliderControl
              label={t.boxLineThreshold}
              value={settings.threshold}
              min={8}
              max={250}
              onChange={(threshold) => patch({ threshold })}
            />
            <p className="text-[11px] leading-relaxed text-muted-foreground">{t.boxLineHint}</p>
            <p className="text-[11px] leading-relaxed text-muted-foreground">{t.boxLineHighNote}</p>
          </>
        ) : (
          <>
            <SliderControl
              label={t.backgroundCutoff}
              value={settings.asciiCutoff}
              min={0}
              max={140}
              onChange={(asciiCutoff) => patch({ asciiCutoff })}
            />
            <p className="text-[11px] leading-relaxed text-muted-foreground">{t.backgroundCutoffHint}</p>
            {supportsCustomRamp ? (
              <>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label htmlFor="custom-ramp" className="text-xs text-muted-foreground">
                      {t.customRamp}
                    </label>
                    <button
                      type="button"
                      onClick={() => patch({ customRamp: "" })}
                      disabled={!settings.customRamp}
                      className="text-[11px] text-muted-foreground hover:text-foreground disabled:opacity-40"
                    >
                      {t.resetRamp}
                    </button>
                  </div>
                  <input
                    id="custom-ramp"
                    type="text"
                    value={settings.customRamp}
                    placeholder={
                      settings.mode === "letters"
                        ? GLYPH_RAMPS.letters
                        : settings.mode === "numbers"
                          ? GLYPH_RAMPS.numbers
                          : GLYPH_RAMPS.symbols
                    }
                    onChange={(e) => patch({ customRamp: e.target.value })}
                    className="h-8 w-full rounded-lg border border-border bg-background px-2.5 font-mono text-xs text-foreground outline-none placeholder:text-muted-foreground/60 focus:border-primary"
                  />
                  <p className="text-[11px] leading-relaxed text-muted-foreground">{t.customRampHint}</p>
                </div>
                <SwitchControl
                  label={t.directionalFlow}
                  hint={t.directionalHint}
                  checked={settings.directionalFlow}
                  onCheckedChange={(directionalFlow) => patch({ directionalFlow })}
                />
              </>
            ) : null}
          </>
        )}
        <SwitchControl label={t.invertColors} checked={settings.invert} onCheckedChange={(invert) => patch({ invert })} />
        <p className="rounded-lg border border-border bg-muted/30 p-2.5 text-[11px] leading-relaxed text-muted-foreground">
          {t.plainTextLimitation}
        </p>
      </div>

      <div className="space-y-1.5">
        <SectionTitle title={t.previewFont} />
        <Select
          value={settings.font}
          onValueChange={(font) => {
            if (font) patch({ font: font as FontOption });
          }}
        >
          <SelectTrigger className="w-full">
            <SelectValue>
              {(value: string) => FONT_OPTIONS.find((option) => option.value === value)?.label ?? ""}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {FONT_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <p className="text-[11px] leading-relaxed text-muted-foreground">{t.fontHint}</p>
      </div>

      <div className={cn("rounded-lg border border-border bg-muted/30 p-2.5 font-mono text-[11px] text-muted-foreground")}>
        {engineNote}
      </div>
    </div>
  );
}
