import { CheckIcon, MinusIcon } from "lucide-react"

import { Spinner } from "@/components/ui/spinner"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { sourceInfo, stageIds, type StageId } from "@/lib/domain"
import type { RunState } from "@/lib/run-state"
import { cn } from "@/lib/utils"

const stageLabels: Record<StageId, string> = {
  fetch: "Fetch",
  embed: "Embed",
  rank: "Rank",
  rerank: "Rerank",
  judge: "Review",
  generate: "Write",
}

/** Run status in one strip: it is status, not content, so it should cost one line, not a card. */
export function PipelineProgress({ state }: { state: RunState }) {
  const current = stageIds
    .map((id) => state.stages[id])
    .findLast((s) => s.status !== "pending")
  const okSources = state.sources.filter((s) => !s.error)
  const failedSources = state.sources.filter((s) => s.error)

  return (
    <div className="flex flex-col gap-2 rounded-xl border bg-card px-4 py-3">
      <ol className="flex items-center gap-1.5" aria-label="Search progress">
        {stageIds.map((id, i) => {
          const stage = state.stages[id]
          return (
            <li key={id} className="flex min-w-0 flex-1 items-center gap-1.5">
              <Tooltip>
                <TooltipTrigger
                  render={
                    <span
                      className={cn(
                        "flex shrink-0 items-center gap-1.5 rounded-full py-0.5 pr-2 pl-0.5 text-xs transition-colors duration-300",
                        stage.status === "running" && "bg-accent font-medium",
                        stage.status === "pending" && "text-muted-foreground"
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
                      stage.status === "pending" && "border-dashed"
                    )}
                  >
                    {stage.status === "done" && (
                      <CheckIcon className="size-2.5" />
                    )}
                    {stage.status === "running" && (
                      <Spinner className="size-2.5" />
                    )}
                    {stage.status === "skipped" && (
                      <MinusIcon className="size-2.5" />
                    )}
                  </span>
                  <span className="hidden sm:inline">{stageLabels[id]}</span>
                </TooltipTrigger>
                <TooltipContent>{stage.detail || "Waiting"}</TooltipContent>
              </Tooltip>
              {i < stageIds.length - 1 && (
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
          )
        })}
      </ol>
      <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
        <span className="text-foreground">
          {state.status === "running"
            ? (current?.detail ?? "Starting")
            : "Finished."}
        </span>
        {okSources.length > 0 && (
          <span>
            {okSources
              .map((s) => `${sourceInfo[s.source].label} ${s.count}`)
              .join(" · ")}
          </span>
        )}
        {failedSources.map((s) => (
          <Tooltip key={s.source}>
            <TooltipTrigger
              render={
                <span className="cursor-help line-through decoration-muted-foreground/60" />
              }
            >
              {sourceInfo[s.source].label}
            </TooltipTrigger>
            <TooltipContent className="max-w-xs">{s.error}</TooltipContent>
          </Tooltip>
        ))}
      </p>
    </div>
  )
}
