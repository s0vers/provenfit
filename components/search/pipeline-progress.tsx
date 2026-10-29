import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import { sourceInfo } from "@/lib/domain"
import type { RunState } from "@/lib/run-state"

/**
 * What each source brought, under the task's progress while the search runs and alone once it ends. The stage
 * strip is `<TaskProgress>`'s, so the search shows one stage display, as every other task does.
 */
export function PipelineProgress({ state }: { state: RunState }) {
  const okSources = state.sources.filter((s) => !s.error)
  const failedSources = state.sources.filter((s) => s.error)
  const finished = state.status === "done"
  if (!state.sources.length && !finished) return null

  return (
    <p className="flex flex-wrap items-center gap-x-2 px-1 text-xs text-muted-foreground">
      {finished && <span className="text-foreground">Finished.</span>}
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
  )
}
