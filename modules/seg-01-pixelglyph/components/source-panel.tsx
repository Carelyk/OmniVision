"use client"

import * as React from "react"
import {
  Crop,
  FlipHorizontal2,
  FlipVertical2,
  ImagePlus,
  RotateCw,
  Sparkles,
  Upload,
} from "lucide-react"
import { Button } from "@/modules/shared-core/components/ui/button"
import { SectionTitle, SliderControl, SwitchControl } from "./controls"
import type { Messages } from "@/modules/seg-01-pixelglyph/lib/i18n"
import type { SourceSettings } from "@/modules/seg-01-pixelglyph/lib/types"
import { cn } from "@/modules/shared-core/lib/utils"

export function SourcePanel({
  settings,
  onChange,
  hasImage,
  fileName,
  isDragging,
  bgProgress,
  onFile,
  onDropZoneDrag,
  onCrop,
  onRemoveBackground,
  t,
}: {
  settings: SourceSettings
  onChange: (next: SourceSettings) => void
  hasImage: boolean
  fileName: string | null
  isDragging: boolean
  bgProgress: string | null
  onFile: (file: File) => void
  onDropZoneDrag: (dragging: boolean) => void
  onCrop: () => void
  onRemoveBackground: () => void
  t: Messages
}) {
  const inputRef = React.useRef<HTMLInputElement | null>(null);

  return (
    <div className="space-y-5">
      <div>
        <SectionTitle title={t.imageSource} />
        <div
          role="button"
          tabIndex={0}
          onClick={() => inputRef.current?.click()}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") inputRef.current?.click();
          }}
          onDragOver={(e) => {
            e.preventDefault();
            onDropZoneDrag(true);
          }}
          onDragLeave={() => onDropZoneDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            onDropZoneDrag(false);
            const file = e.dataTransfer.files?.[0];
            if (file) onFile(file);
          }}
          className={cn(
            "flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-muted/40 px-4 py-7 text-center transition-colors hover:border-primary/60 hover:bg-muted/70",
            isDragging && "border-primary bg-primary/10",
          )}
        >
          <div className="flex size-9 items-center justify-center rounded-lg bg-background text-primary shadow-xs">
            {hasImage ? <Upload className="size-4" /> : <ImagePlus className="size-5" />}
          </div>
          <p className="text-xs font-medium text-foreground">
            {isDragging ? t.dropActive : hasImage ? t.replaceImage : t.dropDefault}
          </p>
          <p className="max-w-full truncate text-[11px] text-muted-foreground">
            {fileName ?? t.dropOrBrowse}
          </p>
          <input
            ref={inputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onFile(file);
              e.target.value = "";
            }}
          />
        </div>
      </div>

      <div>
        <SectionTitle title={t.transform} />
        <div className="grid grid-cols-2 gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!hasImage}
            onClick={onCrop}
            className="justify-start gap-2"
          >
            <Crop className="size-4" />
            {t.crop}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!hasImage}
            onClick={() => onChange({ ...settings, rotation: ((settings.rotation + 90) % 360) as 0 | 90 | 180 | 270 })}
            className="justify-start gap-2"
          >
            <RotateCw className="size-4" />
            {t.rotate}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!hasImage}
            onClick={() => onChange({ ...settings, flipH: !settings.flipH })}
            className={cn("justify-start gap-2", settings.flipH && "border-primary/60 text-primary")}
          >
            <FlipHorizontal2 className="size-4" />
            {t.flipH}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!hasImage}
            onClick={() => onChange({ ...settings, flipV: !settings.flipV })}
            className={cn("justify-start gap-2", settings.flipV && "border-primary/60 text-primary")}
          >
            <FlipVertical2 className="size-4" />
            {t.flipV}
          </Button>
        </div>
      </div>

      <div className="space-y-3 rounded-xl border border-border bg-muted/30 p-3">
        <SectionTitle title={t.backgroundCleanup} />
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={!hasImage || Boolean(bgProgress)}
          onClick={onRemoveBackground}
          className="w-full justify-center gap-2"
        >
          <Sparkles className="size-4" />
          {bgProgress ? bgProgress : t.removeBackground}
        </Button>
        <p className="text-[11px] leading-relaxed text-muted-foreground">
          {t.removeBackgroundHint}
        </p>
        <SliderControl
          label={t.borderTolerance}
          value={settings.borderTolerance}
          min={0}
          max={120}
          onChange={(borderTolerance) => onChange({ ...settings, borderTolerance })}
        />
        <SwitchControl
          label={t.transparentAsEmpty}
          hint={settings.transparentAsEmpty ? t.hintBlankCells : t.hintShadedCells}
          checked={settings.transparentAsEmpty}
          onCheckedChange={(transparentAsEmpty) => onChange({ ...settings, transparentAsEmpty })}
        />
      </div>
    </div>
  );
}
