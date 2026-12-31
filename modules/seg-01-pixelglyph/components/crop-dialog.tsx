"use client"

import * as React from "react"
import { Button } from "@/modules/shared-core/components/ui/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/modules/shared-core/components/ui/dialog"
import type { Messages } from "@/modules/seg-01-pixelglyph/lib/i18n"

export interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

type Handle = "move" | "nw" | "ne" | "sw" | "se";

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

export function CropDialog({
  open,
  onOpenChange,
  image,
  onApply,
  t,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  image: HTMLImageElement | null
  onApply: (rect: CropRect) => void
  t: Messages
}) {
  const [rect, setRect] = React.useState<CropRect>({ x: 0.1, y: 0.1, w: 0.8, h: 0.8 });
  const stageRef = React.useRef<HTMLDivElement | null>(null);
  const dragRef = React.useRef<{
    handle: Handle;
    startX: number;
    startY: number;
    base: CropRect;
    stageW: number;
    stageH: number;
  } | null>(null);

  const startDrag = (handle: Handle, e: React.PointerEvent) => {
    const stage = stageRef.current;
    if (!stage) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const bounds = stage.getBoundingClientRect();
    dragRef.current = {
      handle,
      startX: e.clientX,
      startY: e.clientY,
      base: rect,
      stageW: bounds.width,
      stageH: bounds.height,
    };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = (e.clientX - drag.startX) / drag.stageW;
    const dy = (e.clientY - drag.startY) / drag.stageH;
    const b = drag.base;
    if (drag.handle === "move") {
      setRect({
        ...b,
        x: clamp(b.x + dx, 0, 1 - b.w),
        y: clamp(b.y + dy, 0, 1 - b.h),
      });
      return;
    }
    let x0 = b.x;
    let y0 = b.y;
    let x1 = b.x + b.w;
    let y1 = b.y + b.h;
    if (drag.handle.includes("w")) x0 = clamp(b.x + dx, 0, x1 - 0.05);
    if (drag.handle.includes("e")) x1 = clamp(b.x + b.w + dx, x0 + 0.05, 1);
    if (drag.handle.includes("n")) y0 = clamp(b.y + dy, 0, y1 - 0.05);
    if (drag.handle.includes("s")) y1 = clamp(b.y + b.h + dy, y0 + 0.05, 1);
    setRect({ x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
  };

  const endDrag = () => {
    dragRef.current = null;
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setRect({ x: 0.1, y: 0.1, w: 0.8, h: 0.8 });
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t.cropTitle}</DialogTitle>
          <DialogDescription>{t.cropDescription}</DialogDescription>
        </DialogHeader>
        {image ? (
          <div
            ref={stageRef}
            className="relative mx-auto w-full overflow-hidden rounded-xl border border-border bg-muted/40"
            style={{ aspectRatio: `${image.naturalWidth} / ${image.naturalHeight}`, maxHeight: "52vh" }}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={image.src} alt={t.cropPreviewAlt} className="block size-full object-contain select-none" draggable={false} />
            <div
              className="absolute cursor-move border-2 border-primary bg-primary/10"
              style={{
                left: `${rect.x * 100}%`,
                top: `${rect.y * 100}%`,
                width: `${rect.w * 100}%`,
                height: `${rect.h * 100}%`,
              }}
              onPointerDown={(e) => startDrag("move", e)}
            >
              {(["nw", "ne", "sw", "se"] as const).map((corner) => (
                <span
                  key={corner}
                  onPointerDown={(e) => startDrag(corner, e)}
                  className={`absolute size-3 rounded-sm border border-primary bg-background ${
                    corner === "nw" ? "-top-1.5 -left-1.5 cursor-nwse-resize" :
                    corner === "ne" ? "-top-1.5 -right-1.5 cursor-nesw-resize" :
                    corner === "sw" ? "-bottom-1.5 -left-1.5 cursor-nesw-resize" :
                    "-bottom-1.5 -right-1.5 cursor-nwse-resize"
                  }`}
                />
              ))}
            </div>
          </div>
        ) : null}
        <DialogFooter className="flex justify-end gap-2">
          <DialogClose render={<Button variant="outline" size="sm" />}>{t.cancel}</DialogClose>
          <Button
            size="sm"
            onClick={() => {
              onApply(rect);
              onOpenChange(false);
            }}
          >
            {t.applyCrop}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
