"use client"

import { useState } from "react"
import {
  EllipsisIcon,
  FileCheck2Icon,
  SearchIcon,
  SearchXIcon,
} from "lucide-react"

import { FitGauge } from "@/components/fit-gauge"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Empty,
  EmptyDescription,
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
import {
  jobVerdictLabels,
  jobVerdicts,
  jobVerdictStates,
  nextVerdict,
  type JobPosting,
  type JobVerdict,
} from "@/lib/domain"
import type { RunState } from "@/lib/run-state"
import { cn } from "@/lib/utils"

/** Rows drawn before the rest of a long list is asked for. */
const FIRST_ROWS = 50

export function MatchList({
  state,
  jobs,
  onOpen,
  onMark,
  onReview,
}: {
  state: RunState
  jobs: JobPosting[]
  onOpen: (jobId: string) => void
  onMark: (jobId: string, verdict: JobVerdict | null) => void
  onReview: (jobId: string) => void
}) {
  const [all, setAll] = useState(false)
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

  const hidden = [
    state.hiddenSeen > 0 && `${state.hiddenSeen} seen before hidden`,
    state.hiddenDecided > 0 && `${state.hiddenDecided} you marked hidden`,
    state.hiddenIneligible > 0 &&
      `${state.hiddenIneligible} not hiring in ${state.home || "your country"} hidden`,
    state.hiddenClosed > 0 && `${state.hiddenClosed} closed hidden`,
  ].filter(Boolean)

  if (!jobs.length) {
    if (state.status === "running")
      return (
        <div className="flex flex-col gap-3">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-20 w-full" />
          ))}
        </div>
      )
    // A search that stopped says why above; an empty list under it would only repeat that.
    if (state.status === "error") return null
    return (
      <Empty className="min-h-60 border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <SearchXIcon />
          </EmptyMedia>
          <EmptyTitle>No postings matched the filters</EmptyTitle>
          {hidden.length > 0 && (
            <EmptyDescription>{hidden.join(" · ")}</EmptyDescription>
          )}
        </EmptyHeader>
      </Empty>
    )
  }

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
            ...hidden,
          ].join(" · ")}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ItemGroup className="gap-2">
          {(all ? jobs : jobs.slice(0, FIRST_ROWS)).map((job, i) => {
            const judgement = state.judged[job.id]
            const verdict = state.verdicts[job.id]?.verdict
            return (
              <Item
                key={job.id}
                variant="outline"
                role="listitem"
                className="rise relative flex-nowrap transition-[background-color,border-color,transform] duration-150 ease-(--ease-out) has-[[data-slot=open-job]:active]:scale-[0.99] has-[[data-slot=open-job]:focus-visible]:border-ring has-[[data-slot=open-job]:focus-visible]:ring-[3px] has-[[data-slot=open-job]:focus-visible]:ring-ring/50 [@media(hover:hover)]:hover:border-signal-ink/60 [@media(hover:hover)]:hover:bg-accent/40"
                style={{ "--i": Math.min(i, 10) } as React.CSSProperties}
              >
                <ItemContent className={cn("min-w-0", verdict && "opacity-50")}>
                  <ItemTitle className="w-full">
                    {/* Its hit area stretches over the row; the menu sits above it, so neither button holds the other. */}
                    <button
                      type="button"
                      data-slot="open-job"
                      onClick={() => onOpen(job.id)}
                      className="truncate text-left outline-none after:absolute after:inset-0 after:rounded-lg"
                    >
                      {job.title}
                    </button>
                  </ItemTitle>
                  <ItemDescription className="truncate">
                    {job.company} · {job.location}
                    {job.salary && ` · ${job.salary}`}
                  </ItemDescription>
                </ItemContent>
                <ItemActions className="shrink-0">
                  {verdict && (
                    <Badge variant="outline">{jobVerdictStates[verdict]}</Badge>
                  )}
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
                  ) : (
                    // A running search may still review it, and saves over a review started meanwhile.
                    state.status !== "running" && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="relative z-1 -my-1 pointer-coarse:h-11"
                        onClick={() => onReview(job.id)}
                      >
                        {state.failures[job.id] ? "Retry review" : "Review"}
                      </Button>
                    )
                  )}
                  <VerdictMenu
                    job={job}
                    verdict={verdict}
                    onMark={(chosen) =>
                      onMark(job.id, nextVerdict(verdict, chosen))
                    }
                  />
                </ItemActions>
              </Item>
            )
          })}
        </ItemGroup>
        {!all && jobs.length > FIRST_ROWS && (
          <Button
            variant="outline"
            className="mt-3 w-full"
            onClick={() => setAll(true)}
          >
            Show {jobs.length - FIRST_ROWS} more
          </Button>
        )}
      </CardContent>
    </Card>
  )
}

function VerdictMenu({
  job,
  verdict,
  onMark,
}: {
  job: JobPosting
  verdict: JobVerdict | undefined
  onMark: (chosen: JobVerdict) => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            className="relative z-1 -my-1 pointer-coarse:size-11"
            aria-label={`Mark ${job.title} at ${job.company}`}
          />
        }
      >
        <EllipsisIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-40">
        {jobVerdicts.map((v) => (
          <DropdownMenuCheckboxItem
            key={v}
            checked={verdict === v}
            onCheckedChange={() => onMark(v)}
            className="pointer-coarse:py-2.5"
          >
            {jobVerdictLabels[v]}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
