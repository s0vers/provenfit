"use client"

import type { ComponentProps } from "react"
import { cn } from "@/lib/utils"
import { mono, paper } from "./surfaces"
import { announced, pct } from "../utils/range"
import { formatTokenCount } from "../utils/tokens"

export interface CostLine {
  model: string
  inputTokens: number
  outputTokens: number
  cost: string
  share: number
}

export function CostMeter({
  runCost,
  sessionCost,
  lines,
  className,
  ...props
}: Omit<ComponentProps<"div">, "children" | "runCost" | "sessionCost" | "lines"> & {
  runCost: string
  sessionCost: string
  lines: readonly CostLine[]
}) {
  return (
    <div
      data-slot="cost-meter"
      className={cn(paper, "flex w-full max-w-sm flex-col gap-3 rounded-2xl p-4", className)}

      {...props}
    >
      <div className="flex items-baseline gap-2">
        <span className="text-2xl font-medium tracking-tight tabular-nums">{runCost}</span>
        <span className={cn(mono, "text-muted-foreground")}>today</span>
        <span className={cn(mono, "ms-auto text-muted-foreground tabular-nums")}>
          {sessionCost} in all
        </span>
      </div>

      <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-foreground/[0.06] inset-ring inset-ring-border forced-colors:border">
        {lines.map((line, i) => {
          const width = pct(line.share, 1)
          if (announced(width) === 0) return null
          return (
            <span
              key={line.model}
              role="meter"
              aria-label={`${line.model} cost share`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={announced(width)}
              className={cn(
                "h-full transition-[width] duration-500 forced-color-adjust-none motion-reduce:transition-none",
                i === 0 ? "bg-foreground/80" : i === 1 ? "bg-foreground/45" : "bg-foreground/25",
              )}
              style={{ width: `${width}%` }}
            />
          )
        })}
      </div>

      <div className="flex flex-col gap-1.5">
        {lines.map((line) => (
          <div key={line.model} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="min-w-0 grow truncate text-[13px] text-foreground/75">
              {line.model}
            </span>
            <span className="ms-auto flex min-w-0 items-baseline gap-2">
              <span className={cn(mono, "truncate text-muted-foreground tabular-nums")}>
                {formatTokenCount(line.inputTokens)} in · {formatTokenCount(line.outputTokens)} out
              </span>
              <span className={cn(mono, "shrink-0 text-foreground/75 tabular-nums")}>
                {line.cost}
              </span>
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}
