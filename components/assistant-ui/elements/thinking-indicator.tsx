"use client"

import type { ComponentProps } from "react"
import { cn } from "@/lib/utils"
import { mono, ShimmerLabel } from "./surfaces"

export function ThinkingIndicator({
  label,
  elapsed,
  className,
  ...props
}: Omit<ComponentProps<"div">, "children" | "label" | "elapsed"> & {
  label: string
  elapsed?: string
}) {
  return (
    <div
      data-slot="thinking-indicator"
      className={cn("flex items-center gap-2.5 text-sm text-muted-foreground", className)}

      {...props}
    >
      <span
        aria-hidden
        className="size-1.5 shrink-0 animate-pulse rounded-full bg-muted-foreground motion-reduce:animate-none"
      />
      <ShimmerLabel
        key={label}
        className="relative inline-block min-w-0 animate-in truncate leading-tight duration-300 fade-in slide-in-from-bottom-1"
      >
        {label}
      </ShimmerLabel>
      {elapsed !== undefined && (
        <span className={cn(mono, "shrink-0 text-muted-foreground tabular-nums")}>{elapsed}</span>
      )}
    </div>
  )
}
