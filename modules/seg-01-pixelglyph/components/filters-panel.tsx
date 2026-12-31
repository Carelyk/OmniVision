"use client"

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/modules/shared-core/components/ui/accordion"
import { ResetButton, SegmentedControl, SliderControl, SwitchControl } from "./controls"
import { DEFAULT_FILTERS, FILTER_PRESETS } from "@/modules/seg-01-pixelglyph/lib/presets"
import type { Messages } from "@/modules/seg-01-pixelglyph/lib/i18n"
import type { EdgeMode, FilterPresetId, FilterSettings, SmoothMode } from "@/modules/seg-01-pixelglyph/lib/types"
import { cn } from "@/modules/shared-core/lib/utils"

type SectionKey = "tone" | "spatial" | "edge" | "morph";

const PRESET_LABEL_KEY: Record<FilterPresetId, keyof Messages> = {
  default: "presetDefault",
  "high-detail-braille": "presetHighDetailBraille",
  "clean-ascii-portrait": "presetCleanAsciiPortrait",
  "retro-dither": "presetRetroDither",
  "manga-line-art": "presetMangaLineArt",
  "high-contrast-silhouette": "presetHighContrastSilhouette",
};

export function FiltersPanel({
  settings,
  onChange,
  activePreset,
  onApplyPreset,
  t,
}: {
  settings: FilterSettings
  onChange: (next: FilterSettings) => void
  activePreset: FilterPresetId | null
  onApplyPreset: (id: FilterPresetId) => void
  t: Messages
}) {
  const patch = (partial: Partial<FilterSettings>) => onChange({ ...settings, ...partial });
  const resetSection = (section: SectionKey) => {
    if (section === "tone") {
      patch({
        brightness: DEFAULT_FILTERS.brightness,
        contrast: DEFAULT_FILTERS.contrast,
        gamma: DEFAULT_FILTERS.gamma,
        clahe: DEFAULT_FILTERS.clahe,
        posterize: DEFAULT_FILTERS.posterize,
        mixR: DEFAULT_FILTERS.mixR,
        mixG: DEFAULT_FILTERS.mixG,
        mixB: DEFAULT_FILTERS.mixB,
      });
    } else if (section === "spatial") {
      patch({
        gaussian: DEFAULT_FILTERS.gaussian,
        median: DEFAULT_FILTERS.median,
        smoothMode: DEFAULT_FILTERS.smoothMode,
        smoothStrength: DEFAULT_FILTERS.smoothStrength,
        sharpen: DEFAULT_FILTERS.sharpen,
      });
    } else if (section === "edge") {
      patch({
        edgeMode: DEFAULT_FILTERS.edgeMode,
        cannyLow: DEFAULT_FILTERS.cannyLow,
        cannyHigh: DEFAULT_FILTERS.cannyHigh,
        overlayEdges: DEFAULT_FILTERS.overlayEdges,
      });
    } else {
      patch({
        dilate: DEFAULT_FILTERS.dilate,
        erode: DEFAULT_FILTERS.erode,
        open: DEFAULT_FILTERS.open,
        close: DEFAULT_FILTERS.close,
      });
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-xs font-semibold tracking-wide text-foreground uppercase">{t.stylePresets}</h3>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          {FILTER_PRESETS.map((preset) => {
            const labelKey = PRESET_LABEL_KEY[preset.id];
            const label = String(t[labelKey]);
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onApplyPreset(preset.id)}
                className={cn(
                  "rounded-lg border px-2 py-2 text-left text-[11px] font-medium leading-tight transition-colors",
                  activePreset === preset.id
                    ? "border-primary bg-primary/10 text-foreground"
                    : "border-border bg-background text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      <Accordion multiple defaultValue={["tone"]} className="border-t border-border">
        <AccordionItem value="tone">
          <div className="flex items-center justify-between pr-2">
            <AccordionTrigger className="gap-2 py-3 text-xs font-semibold uppercase tracking-wide">
              {t.toneHistogram}
            </AccordionTrigger>
            <ResetButton label={t.reset} onClick={() => resetSection("tone")} />
          </div>
          <AccordionContent className="space-y-3 pb-4">
            <SliderControl label={t.brightness} value={settings.brightness} min={-100} max={100} onChange={(brightness) => patch({ brightness })} />
            <SliderControl label={t.contrast} value={settings.contrast} min={-100} max={100} onChange={(contrast) => patch({ contrast })} />
            <SliderControl
              label={t.gammaCorrection}
              value={settings.gamma}
              min={0.2}
              max={3}
              step={0.05}
              format={(v) => v.toFixed(2)}
              onChange={(gamma) => patch({ gamma })}
            />
            <SwitchControl label={t.clahe} hint={t.claheHint} checked={settings.clahe} onCheckedChange={(clahe) => patch({ clahe })} />
            <SliderControl
              label={t.posterize}
              value={settings.posterize}
              min={0}
              max={16}
              format={(v) => (v === 0 ? t.off : `${v} ${t.levels}`)}
              onChange={(posterize) => patch({ posterize })}
            />
            <div className="space-y-2 rounded-lg border border-border bg-muted/30 p-2.5">
              <p className="text-[11px] font-medium text-muted-foreground uppercase">{t.rgbChannelMixer}</p>
              <SliderControl label={t.red} value={settings.mixR} min={0} max={1} step={0.01} format={(v) => v.toFixed(2)} onChange={(mixR) => patch({ mixR })} />
              <SliderControl label={t.green} value={settings.mixG} min={0} max={1} step={0.01} format={(v) => v.toFixed(2)} onChange={(mixG) => patch({ mixG })} />
              <SliderControl label={t.blue} value={settings.mixB} min={0} max={1} step={0.01} format={(v) => v.toFixed(2)} onChange={(mixB) => patch({ mixB })} />
            </div>
          </AccordionContent>
        </AccordionItem>

        <AccordionItem value="spatial">
          <div className="flex items-center justify-between pr-2">
            <AccordionTrigger className="gap-2 py-3 text-xs font-semibold uppercase tracking-wide">
              {t.spatialConvolution}
            </AccordionTrigger>
            <ResetButton label={t.reset} onClick={() => resetSection("spatial")} />
          </div>
          <AccordionContent className="space-y-3 pb-4">
            <SliderControl
              label={t.gaussianBlur}
              value={settings.gaussian}
              min={0}
              max={4}
              step={0.1}
              format={(v) => (v === 0 ? t.off : v.toFixed(1))}
              onChange={(gaussian) => patch({ gaussian })}
            />
            <SliderControl
              label={t.medianFilter}
              value={settings.median}
              min={0}
              max={3}
              format={(v) => (v === 0 ? t.off : `${v}px`)}
              onChange={(median) => patch({ median })}
            />
            <div className="space-y-1.5">
              <p className="text-xs text-muted-foreground">{t.bilateralKuwahara}</p>
              <SegmentedControl<SmoothMode>
                value={settings.smoothMode}
                onChange={(smoothMode) => patch({ smoothMode })}
                options={[
                  { value: "off", label: t.off },
                  { value: "bilateral", label: "Bilateral" },
                  { value: "kuwahara", label: "Kuwahara" },
                ]}
              />
            </div>
            {settings.smoothMode !== "off" ? (
              <SliderControl label={t.edgePreserveStrength} value={settings.smoothStrength} min={1} max={10} onChange={(smoothStrength) => patch({ smoothStrength })} />
            ) : null}
            <SliderControl
              label={t.sharpen}
              value={settings.sharpen}
              min={0}
              max={3}
              step={0.1}
              format={(v) => (v === 0 ? t.off : v.toFixed(1))}
              onChange={(sharpen) => patch({ sharpen })}
            />
          </AccordionContent>
        </AccordionItem>

        <AccordionItem value="edge">
          <div className="flex items-center justify-between pr-2">
            <AccordionTrigger className="gap-2 py-3 text-xs font-semibold uppercase tracking-wide">
              {t.edgeDetection}
            </AccordionTrigger>
            <ResetButton label={t.reset} onClick={() => resetSection("edge")} />
          </div>
          <AccordionContent className="space-y-3 pb-4">
            <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-border bg-muted/40 p-1.5">
              {(
                [
                  { value: "none", label: t.edgeNone },
                  { value: "sobel", label: t.edgeSobel },
                  { value: "canny", label: t.edgeCanny },
                  { value: "dog", label: t.edgeDog },
                ] as Array<{ value: EdgeMode; label: string }>
              ).map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => patch({ edgeMode: option.value })}
                  className={cn(
                    "rounded-lg px-2 py-1.5 text-xs font-medium transition-colors",
                    settings.edgeMode === option.value
                      ? "bg-background text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>
            {settings.edgeMode === "canny" ? (
              <>
                <SliderControl label={t.cannyLow} value={settings.cannyLow} min={0} max={180} onChange={(cannyLow) => patch({ cannyLow })} />
                <SliderControl label={t.cannyHigh} value={settings.cannyHigh} min={10} max={255} onChange={(cannyHigh) => patch({ cannyHigh })} />
              </>
            ) : null}
            <SwitchControl
              label={t.overlayEdges}
              checked={settings.overlayEdges}
              onCheckedChange={(overlayEdges) => patch({ overlayEdges })}
            />
          </AccordionContent>
        </AccordionItem>

        <AccordionItem value="morph">
          <div className="flex items-center justify-between pr-2">
            <AccordionTrigger className="gap-2 py-3 text-xs font-semibold uppercase tracking-wide">
              {t.morphological}
            </AccordionTrigger>
            <ResetButton label={t.reset} onClick={() => resetSection("morph")} />
          </div>
          <AccordionContent className="space-y-3 pb-4">
            <SliderControl label={t.dilate} value={settings.dilate} min={0} max={3} onChange={(dilate) => patch({ dilate })} />
            <SliderControl label={t.erode} value={settings.erode} min={0} max={3} onChange={(erode) => patch({ erode })} />
            <SliderControl label={t.open} value={settings.open} min={0} max={3} onChange={(open) => patch({ open })} />
            <SliderControl label={t.close} value={settings.close} min={0} max={3} onChange={(close) => patch({ close })} />
          </AccordionContent>
        </AccordionItem>
      </Accordion>
    </div>
  );
}
