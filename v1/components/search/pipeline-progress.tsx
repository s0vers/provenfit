import { WarningChips } from "@/components/warning-chips"
import { sourceInfo } from "@/lib/domain"
import type { RunState } from "@/lib/run-state"

/**
 * What each source brought, under the task's progress while the search runs. Once it ends, only the boards that
 * failed stay. The stage strip is `<TaskProgress>`'s, so the search shows one stage display, as every other task does.
 */
export function PipelineProgress({ state }: { state: RunState }) {
  const okSources = state.sources.filter((s) => !s.error)
  const failedSources = state.sources.filter((s) => s.error)
  const counts = state.status === "running" && okSources.length > 0
  if (!counts && !failedSources.length) return null

  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-1 text-xs text-muted-foreground">
      {counts && (
        <span>
          {okSources
            .map((s) => `${sourceInfo[s.source].label} ${s.count}`)
            .join(" · ")}
        </span>
      )}
      <WarningChips
        warnings={failedSources.map((s) => ({
          code: `source:${s.source}`,
          label: `${sourceInfo[s.source].label} failed`,
          message: s.error ?? "",
        }))}
      />
    </div>
  )
}
