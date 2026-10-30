"use client"

import { useState } from "react"
import { CheckIcon, MinusIcon, XIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { WarningChips } from "@/components/warning-chips"
import type { Task } from "@/hooks/use-task"
import { formatElapsed, formatUsd } from "@/lib/format"
import { stagePlans, stripStages } from "@/lib/task-view"
import { cn } from "@/lib/utils"

/**
 * Every task's status in the same shape: the current stage, elapsed time and running cost on one line with Cancel,
 * the kind's stage strip below it, then its warnings, and the error if it failed.
 */
export function TaskProgress({ task }: { task: Task<unknown> }) {
  const [cancelling, setCancelling] = useState(false)
  const [cancelError, setCancelError] = useState<string | null>(null)
  // A finished task's result is the owning page's to show.
  if (task.status === "idle" || task.status === "done") return null
  const running = task.status === "running"
  const line = running
    ? task.stage?.detail || task.stage?.stage || "Starting"
    : (task.error ?? "Cancelled.")
  const plan = task.kind ? stagePlans[task.kind] : undefined

  async function cancel() {
    setCancelling(true)
    setCancelError(null)
    try {
      await task.cancel()
    } catch (error) {
      setCancelError((error as Error).message)
      setCancelling(false)
    }
  }

  return (
    <div className="flex flex-col gap-2 rounded-xl border bg-card px-4 py-3">
      <div className="flex items-center gap-2">
        {running && <Spinner className="size-3.5 shrink-0 text-signal-ink" />}
        <p
          role="status"
          className={cn(
            "min-w-0 flex-1 text-sm",
            // The stage line moves too often to wrap; an error stays, and is read in full.
            running && "truncate",
            task.error && "text-destructive"
          )}
          title={running ? line : undefined}
        >
          {line}
        </p>
        {task.startedAt && (
          <span
            className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums"
            title={
              task.tokens
                ? `${task.tokens.toLocaleString("en-US")} tokens`
                : undefined
            }
          >
            {formatElapsed(task.elapsedMs)}
            {task.costUsd > 0 && ` · ${formatUsd(task.costUsd)}`}
          </span>
        )}
        {running && (
          <Button
            variant="outline"
            size="sm"
            disabled={cancelling}
            onClick={cancel}
          >
            Cancel
          </Button>
        )}
      </div>
      {plan && plan.length > 1 && (
        <StageStrip stages={stripStages(plan, task)} />
      )}
      {running && cancelError && (
        <p className="text-sm text-destructive">{cancelError}</p>
      )}
      <WarningChips warnings={task.warnings} />
    </div>
  )
}

function StageStrip({ stages }: { stages: ReturnType<typeof stripStages> }) {
  return (
    <ol className="flex items-center gap-1.5" aria-label="Stages">
      {stages.map((stage, i) => (
        <li
          key={stage.id}
          // The connectors take the slack, so the last stage is only as wide as its pill.
          className="flex min-w-0 flex-1 items-center gap-1.5 last:flex-none"
        >
          <Tooltip>
            <TooltipTrigger
              render={
                <span
                  className={cn(
                    "flex shrink-0 items-center gap-1.5 rounded-full py-0.5 pr-0.5 pl-0.5 text-xs transition-colors duration-300 sm:pr-2",
                    stage.status === "running" && "bg-accent pr-2",
                    stage.status === "pending" && "text-muted-foreground",
                    stage.status === "failed" && "pr-2 text-destructive"
                  )}
                />
              }
            >
              <span
                className={cn(
                  "flex size-4 items-center justify-center rounded-full border",
                  stage.status === "done" &&
                    "border-signal-ink bg-signal text-signal-foreground",
                  stage.status === "running" &&
                    "border-signal-ink text-signal-ink",
                  stage.status === "pending" && "border-dashed",
                  stage.status === "failed" && "border-destructive"
                )}
              >
                {stage.status === "done" && <CheckIcon className="size-2.5" />}
                {stage.status === "running" && <Spinner className="size-2.5" />}
                {stage.status === "skipped" && (
                  <MinusIcon className="size-2.5" />
                )}
                {stage.status === "failed" && <XIcon className="size-2.5" />}
              </span>
              {/* A phone has room for the current stage's name only; the rest stay icons. */}
              <span
                className={cn(
                  stage.status !== "running" &&
                    stage.status !== "failed" &&
                    "sr-only sm:not-sr-only"
                )}
              >
                {stage.label}
              </span>
            </TooltipTrigger>
            <TooltipContent>{stage.detail || "Waiting"}</TooltipContent>
          </Tooltip>
          {i < stages.length - 1 && (
            <span className="relative h-px flex-1 overflow-hidden bg-border">
              <span
                className="absolute inset-0 origin-left bg-signal-ink transition-transform duration-500 ease-(--ease-out)"
                style={{
                  transform: `scaleX(${stage.status === "done" || stage.status === "skipped" ? 1 : 0})`,
                }}
              />
            </span>
          )}
        </li>
      ))}
    </ol>
  )
}
