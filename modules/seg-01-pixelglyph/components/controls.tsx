"use client"

import * as React from "react"
import { RotateCcw } from "lucide-react"
import { Button } from "@/modules/shared-core/components/ui/button"
import { Slider } from "@/modules/shared-core/components/ui/slider"
import { Switch } from "@/modules/shared-core/components/ui/switch"
import { cn } from "@/modules/shared-core/lib/utils"

export function SectionTitle({
  title,
  action,
}: {
  title: string
  action?: React.ReactNode
}) {
  return (
    <div className="mb-2 flex items-center justify-between">
      <h3 className="text-xs font-semibold tracking-wide text-foreground uppercase">{title}</h3>
      {action}
    </div>
  )
}

export function ResetButton({ onClick, label = "Reset" }: { onClick: () => void; label?: string }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      onClick={onClick}
      className="text-muted-foreground"
      aria-label={label}
    >
      <RotateCcw className="size-4" />
      {label}
    </Button>
  )
}

export function SliderControl({
  label,
  value,
  min,
  max,
  step = 1,
  format,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  format?: (value: number) => string
  onChange: (value: number) => void
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-mono text-foreground tabular-nums">{format ? format(value) : value}</span>
      </div>
      <Slider
        value={value}
        min={min}
        max={max}
        step={step}
        onValueChange={(next) => {
          const v = Array.isArray(next) ? next[0] : next;
          if (typeof v === "number") onChange(v);
        }}
      />
    </div>
  )
}

export function SwitchControl({
  label,
  checked,
  onCheckedChange,
  hint,
}: {
  label: string
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  hint?: string
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-1">
      <div className="min-w-0">
        <p className="text-xs text-foreground">{label}</p>
        {hint ? <p className="text-[11px] text-muted-foreground">{hint}</p> : null}
      </div>
      <Switch checked={checked} onCheckedChange={onCheckedChange} size="sm" />
    </div>
  )
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  className,
}: {
  options: Array<{ value: T; label: string }>
  value: T
  onChange: (value: T) => void
  className?: string
}) {
  return (
    <div className={cn("grid gap-1 rounded-lg border border-border bg-muted/40 p-1.5", className)}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          onClick={() => onChange(option.value)}
          className={cn(
            "rounded-lg px-2 py-1.5 text-xs font-medium transition-colors",
            value === option.value
              ? "bg-background text-foreground shadow-xs"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
