"use client"

import { useState } from "react"
import {
  ChevronDownIcon,
  EllipsisIcon,
  FileCheck2Icon,
  SearchXIcon,
} from "lucide-react"

import { FitGauge } from "@/components/fit-gauge"
import { SourceCredit } from "@/components/source-credit"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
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
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { Skeleton } from "@/components/ui/skeleton"
import { Spinner } from "@/components/ui/spinner"
import { WarningChips } from "@/components/warning-chips"
import {
  jobVerdictLabels,
  jobVerdicts,
  jobVerdictStates,
  nextVerdict,
  sourceInfo,
  type JobPosting,
  type JobVerdict,
} from "@/lib/domain"
import type { RunState } from "@/lib/run-state"

/** Rows drawn before the rest of a long list is asked for. */
const FIRST_ROWS = 50

/** Marks that set a posting aside: it moves to the end, and is not offered a review. */
const SET_ASIDE: JobVerdict[] = ["ignored", "unfit"]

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
  // Before the first search, the search bar is the whole page.
  if (state.status === "idle") return null

  const hidden = [
    { count: state.hiddenSeen, label: "Seen before" },
    { count: state.hiddenDecided, label: "Marked in an earlier search" },
    {
      count: state.hiddenIneligible,
      label: `Not hiring in ${state.home || "your country"}`,
    },
    { count: state.hiddenClosed, label: "Closed" },
  ].filter((h) => h.count > 0)
  const hiddenTotal = hidden.reduce((n, h) => n + h.count, 0)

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
            <EmptyDescription>
              {hidden
                .map((h) => `${h.count} ${h.label.toLowerCase()}`)
                .join(" · ")}
            </EmptyDescription>
          )}
        </EmptyHeader>
      </Empty>
    )
  }

  const setAside = (job: JobPosting) => {
    const verdict = state.verdicts[job.id]?.verdict
    return !!verdict && SET_ASIDE.includes(verdict)
  }
  const open = jobs.filter((j) => !setAside(j))
  const marked = jobs.filter(setAside)
  const row = (job: JobPosting, i: number) => (
    <MatchRow
      key={job.id}
      job={job}
      index={i}
      state={state}
      onOpen={onOpen}
      onMark={onMark}
      onReview={onReview}
    />
  )

  return (
    <Card>
      <CardHeader>
        <CardTitle>Matches</CardTitle>
        {hiddenTotal > 0 && (
          <CardAction>
            <Popover>
              <PopoverTrigger
                render={
                  <Button
                    variant="ghost"
                    size="sm"
                    className="-my-1 text-muted-foreground tabular-nums"
                  />
                }
              >
                {hiddenTotal} hidden
              </PopoverTrigger>
              <PopoverContent align="end" className="w-64">
                <dl className="flex flex-col gap-1.5 text-sm">
                  {hidden.map((h) => (
                    <div key={h.label} className="flex justify-between gap-4">
                      <dt className="text-muted-foreground">{h.label}</dt>
                      <dd className="tabular-nums">{h.count}</dd>
                    </div>
                  ))}
                </dl>
              </PopoverContent>
            </Popover>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {open.length > 0 && (
          <ItemGroup className="gap-2">
            {(all ? open : open.slice(0, FIRST_ROWS)).map(row)}
          </ItemGroup>
        )}
        {!all && open.length > FIRST_ROWS && (
          <Button
            variant="outline"
            className="w-full"
            onClick={() => setAll(true)}
          >
            Show {open.length - FIRST_ROWS} more
          </Button>
        )}
        {marked.length > 0 && (
          <Collapsible className="group/marked">
            <CollapsibleTrigger className="-mx-2 flex min-h-9 items-center gap-2 rounded-md px-2 text-left text-sm text-muted-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 pointer-coarse:min-h-11 [@media(hover:hover)]:hover:text-foreground">
              <ChevronDownIcon className="size-4 -rotate-90 transition-transform duration-150 ease-(--ease-out) group-data-open/marked:rotate-0" />
              Marked
              <span className="tabular-nums">{marked.length}</span>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <ItemGroup className="gap-2 pt-2">{marked.map(row)}</ItemGroup>
            </CollapsibleContent>
          </Collapsible>
        )}
      </CardContent>
    </Card>
  )
}

function MatchRow({
  job,
  index,
  state,
  onOpen,
  onMark,
  onReview,
}: {
  job: JobPosting
  index: number
  state: RunState
  onOpen: (jobId: string) => void
  onMark: (jobId: string, verdict: JobVerdict | null) => void
  onReview: (jobId: string) => void
}) {
  const judgement = state.judged[job.id]
  const verdict = state.verdicts[job.id]?.verdict
  const failure = state.failures[job.id]
  const threshold = state.criteria?.minScore ?? 70
  // A running search may still review it, and saves over a review started meanwhile.
  const reviewable =
    state.status !== "running" && !(verdict && SET_ASIDE.includes(verdict))
  const badges = (verdict ||
    state.applications[job.id] ||
    sourceInfo[job.source].creditEach) && (
    <>
      <SourceCredit job={job} />
      {verdict && <Badge variant="outline">{jobVerdictStates[verdict]}</Badge>}
      {state.applications[job.id] && (
        <Badge variant="secondary">
          <FileCheck2Icon data-icon="inline-start" />
          <span className="max-sm:sr-only">Docs</span>
        </Badge>
      )}
    </>
  )

  return (
    <Item
      variant="outline"
      role="listitem"
      className="rise relative flex-nowrap transition-[background-color,border-color,transform] duration-150 ease-(--ease-out) has-[[data-slot=open-job]:active]:scale-[0.99] has-[[data-slot=open-job]:focus-visible]:border-ring has-[[data-slot=open-job]:focus-visible]:ring-[3px] has-[[data-slot=open-job]:focus-visible]:ring-ring/50 [@media(hover:hover)]:hover:border-signal-ink/60 [@media(hover:hover)]:hover:bg-accent/40"
      style={{ "--i": Math.min(index, 10) } as React.CSSProperties}
    >
      <ItemContent className="min-w-0">
        <ItemTitle className="line-clamp-none w-full sm:line-clamp-1">
          {/* Its hit area stretches over the row; the menu sits above it, so neither button holds the other. */}
          <button
            type="button"
            data-slot="open-job"
            onClick={() => onOpen(job.id)}
            className="line-clamp-2 text-left text-pretty outline-none after:absolute after:inset-0 after:rounded-lg sm:line-clamp-1"
          >
            {job.title}
          </button>
        </ItemTitle>
        <ItemDescription className="truncate">
          {job.company} · {job.location}
          {job.salary && ` · ${job.salary}`}
        </ItemDescription>
        {badges && <div className="flex gap-1.5 sm:hidden">{badges}</div>}
      </ItemContent>
      <ItemActions className="shrink-0">
        {badges && <div className="hidden gap-2 sm:flex">{badges}</div>}
        {judgement ? (
          <FitGauge judgement={judgement} threshold={threshold} />
        ) : state.judging.includes(job.id) ? (
          <Badge variant="outline">
            <Spinner data-icon="inline-start" />
            Reviewing
          </Badge>
        ) : failure && reviewable ? (
          <div className="relative z-1">
            <WarningChips
              warnings={[
                {
                  code: `review-failed:${job.id}`,
                  label: "Review failed",
                  message: failure,
                  onRetry: () => onReview(job.id),
                },
              ]}
            />
          </div>
        ) : (
          reviewable && (
            <Button
              variant="outline"
              size="sm"
              className="relative z-1 -my-1"
              onClick={() => onReview(job.id)}
            >
              Review
            </Button>
          )
        )}
        <VerdictMenu
          job={job}
          verdict={verdict}
          onMark={(chosen) => onMark(job.id, nextVerdict(verdict, chosen))}
        />
      </ItemActions>
    </Item>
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
            className="relative z-1 -my-1"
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
