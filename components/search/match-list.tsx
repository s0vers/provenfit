import { FileCheck2Icon, SearchIcon, SearchXIcon } from "lucide-react"

import { FitGauge } from "@/components/fit-gauge"
import { Badge } from "@/components/ui/badge"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import type { JobPosting } from "@/lib/domain"
import type { RunState } from "@/lib/run-state"

export function MatchList({
  state,
  jobs,
  onOpen,
}: {
  state: RunState
  jobs: JobPosting[]
  onOpen: (jobId: string) => void
}) {
  if (state.status === "idle") {
    return (
      <Empty className="min-h-80 border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <SearchIcon />
          </EmptyMedia>
          <EmptyTitle>No search yet</EmptyTitle>
        </EmptyHeader>
      </Empty>
    )
  }

  if (!jobs.length) {
    return state.status === "running" ? (
      <div className="flex flex-col gap-3">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-20 w-full" />
        ))}
      </div>
    ) : (
      <Empty className="min-h-60 border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <SearchXIcon />
          </EmptyMedia>
          <EmptyTitle>No postings matched the filters</EmptyTitle>
        </EmptyHeader>
      </Empty>
    )
  }

  const rank = new Map(state.ranked.map((r) => [r.jobId, r]))
  const threshold = state.criteria?.minScore ?? 70
  const reviewed = jobs.filter((j) => state.judged[j.id]).length

  return (
    <Card>
      <CardHeader>
        <CardTitle>Matches</CardTitle>
        <CardDescription>
          {[
            `${reviewed} reviewed`,
            `${jobs.length - reviewed} ranked by retrieval`,
            state.hiddenSeen > 0 && `${state.hiddenSeen} seen before hidden`,
            state.hiddenIneligible > 0 &&
              `${state.hiddenIneligible} not hiring in ${state.home || "your country"} hidden`,
            state.hiddenClosed > 0 && `${state.hiddenClosed} closed hidden`,
          ]
            .filter(Boolean)
            .join(" · ")}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ItemGroup className="gap-2">
          {jobs.map((job, i) => {
            const judgement = state.judged[job.id]
            const r = rank.get(job.id)
            return (
              <Item
                key={job.id}
                variant="outline"
                render={<button type="button" onClick={() => onOpen(job.id)} />}
                className="rise text-left transition-[background-color,border-color,transform] duration-150 ease-(--ease-out) active:scale-[0.99] [@media(hover:hover)]:hover:border-signal-ink/60 [@media(hover:hover)]:hover:bg-accent/40"
                style={{ "--i": Math.min(i, 10) } as React.CSSProperties}
              >
                <ItemContent className="min-w-0">
                  <ItemTitle className="w-full truncate">{job.title}</ItemTitle>
                  <ItemDescription className="truncate">
                    {job.company} · {job.location}
                    {job.salary && ` · ${job.salary}`}
                  </ItemDescription>
                </ItemContent>
                <ItemActions>
                  {state.applications[job.id] && (
                    <Badge variant="secondary">
                      <FileCheck2Icon data-icon="inline-start" />
                      Docs
                    </Badge>
                  )}
                  {judgement ? (
                    <FitGauge judgement={judgement} threshold={threshold} />
                  ) : state.judging.includes(job.id) ? (
                    <Badge variant="outline">
                      <Spinner data-icon="inline-start" />
                      Reviewing
                    </Badge>
                  ) : state.failures[job.id] ? (
                    <Badge variant="destructive">Review failed</Badge>
                  ) : (
                    r && (
                      <Badge
                        variant="outline"
                        className="text-muted-foreground tabular-nums"
                      >
                        similarity {r.similarity.toFixed(2)}
                      </Badge>
                    )
                  )}
                </ItemActions>
              </Item>
            )
          })}
        </ItemGroup>
      </CardContent>
    </Card>
  )
}
