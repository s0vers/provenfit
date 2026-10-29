"use client"

import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { WarningChips } from "@/components/warning-chips"
import type { Task } from "@/hooks/use-task"
import { cn } from "@/lib/utils"

/** One line of task status: the current stage while it runs, with Cancel, its warnings, and the error if it failed. */
export function TaskProgress({ task }: { task: Task<unknown> }) {
  const [cancelling, setCancelling] = useState(false)
  const [cancelError, setCancelError] = useState<string | null>(null)
  // A finished task's result is the owning page's to show.
  if (task.status === "idle" || task.status === "done") return null
  const running = task.status === "running"
  const line = running
    ? task.stage?.detail || task.stage?.stage || "Starting"
    : (task.error ?? "Cancelled.")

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
    <div className="flex flex-col gap-1.5 rounded-xl border bg-card px-4 py-3">
      <div className="flex items-center gap-2">
        {running && <Spinner className="size-3.5 shrink-0 text-signal-ink" />}
        <p
          role="status"
          className={cn(
            "min-w-0 flex-1 text-sm",
            task.error && "text-destructive"
          )}
        >
          {line}
        </p>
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
      {running && cancelError && (
        <p className="text-sm text-destructive">{cancelError}</p>
      )}
      <WarningChips warnings={task.warnings} />
    </div>
  )
}
