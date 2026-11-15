"use client"

import { ChevronDownIcon, PinIcon } from "lucide-react"
import { useState, useTransition } from "react"

import { loadJob, moveApplication, moveBack, setPinned, type LoadedJob } from "@/app/actions"
import { StageSelect } from "@/components/applications/stage-select"
import { ButtonLink } from "@/components/button-link"
import { ProofCount, ProofStrip } from "@/components/proof"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { documentNames, pdfPath } from "@/lib/applications/document"
import { stageNames, stages } from "@/lib/applications/stages"
import { cn } from "@/lib/utils"

import { JobActions } from "./job-actions"
import { dayOf, jobPath, type JobRowData } from "./job-path"
import { ReviewFindings } from "./review"

const stageItems = stages.map((stage) => ({ value: stage, label: stageNames[stage] }))

/** What opens under a job when it is clicked: what matches and what does not, what is written, what to do. */
function JobDetails({
  jobId,
  job,
  changed,
}: {
  jobId: string
  job: LoadedJob
  /** Reads the job again after something on it changed. */
  changed: () => void
}) {
  const [moving, move] = useTransition()
  if (!job)
    return <p className="text-[13px] text-muted-foreground">This job is no longer stored.</p>
  return (
    <div className="flex flex-col gap-3">
      {job.review ? (
        <div>
          <ReviewFindings summary={job.review.summary} requirements={job.review.requirements} />
        </div>
      ) : (
        <p className="text-[13px] text-muted-foreground">
          Not reviewed yet. A review checks each thing the posting asks for against your facts.
        </p>
      )}
      {job.description && !job.review && (
        <p className="line-clamp-6 text-[13px] whitespace-pre-wrap text-muted-foreground">
          {job.description}
        </p>
      )}
      {job.shelf === "unfit" ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            size="xs"
            variant="secondary"
            disabled={moving}
            onClick={() =>
              move(async () => {
                await moveBack(jobId)
                changed()
              })
            }
          >
            Move back
          </Button>
        </div>
      ) : (
        <JobActions
          job={{ id: jobId, title: job.title, company: job.company }}
          reviewed={job.review !== null}
          written={job.written}
          changed={changed}
        />
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        {job.written.map((kind) => (
          <ButtonLink key={kind} size="xs" variant="outline" href={pdfPath(jobId, kind)} external>
            {documentNames[kind]} PDF
          </ButtonLink>
        ))}
        {job.url && (
          <ButtonLink size="xs" variant="outline" href={job.url} external>
            Open the posting
          </ButtonLink>
        )}
        <ButtonLink size="xs" variant="outline" href={jobPath(jobId)}>
          Open as a page
        </ButtonLink>
        <StageSelect
          stage={job.stage ?? "reviewed"}
          stages={stageItems}
          move={async (form) => {
            await moveApplication(jobId, form)
            changed()
          }}
        />
      </div>
    </div>
  )
}

/** Pin keeps a job listed however old it gets. It is a toggle beside the row, not inside its button. */
function PinToggle({ jobId, pinned }: { jobId: string; pinned: boolean }) {
  const [on, setOn] = useState(pinned)
  const [saving, save] = useTransition()
  const label = on ? "Unpin" : "Pin"
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={label}
            aria-pressed={on}
            disabled={saving}
            className={cn("flex-none", on ? "text-primary" : "text-muted-foreground")}
            onClick={() => {
              setOn(!on)
              save(() => setPinned(jobId, !on))
            }}
          />
        }
      >
        <PinIcon className={cn(on && "fill-current")} />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

/**
 * One job as a row that opens in place. Clicking it shows the job's details right there, in the conversation,
 * the panel or the page it is in, so looking closer at a job never means leaving what the user was doing.
 */
export function JobRow({
  job,
  card,
  current,
}: {
  job: JobRowData
  /** In the Today panel each job is a card of its own; elsewhere it is a row of a list. */
  card?: boolean
  /** The job whose chat is open, outlined as the mockup draws it. */
  current?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [loaded, setLoaded] = useState<LoadedJob | undefined>()
  const [loading, load] = useTransition()
  const read = () => load(async () => setLoaded(await loadJob(job.jobId)))
  const toggle = () => {
    setOpen(!open)
    // Read when first opened, and again each time, since a review or a resume may have been made since.
    if (!open) read()
  }
  const where = [job.company, job.location].filter(Boolean).join(" · ")
  const about = [
    job.postedAt && `Posted ${dayOf(job.postedAt)}`,
    job.searches?.length ? job.searches.join(", ") : job.sourceLabel,
  ]
    .filter(Boolean)
    .join(" · ")
  const marks = (
    <>
      {job.unfit && <Badge variant="secondary">Not a fit</Badge>}
      {job.closed && <Badge variant="secondary">Closed</Badge>}
      {job.stage && <Badge variant="outline">{stageNames[job.stage]}</Badge>}
    </>
  )

  return (
    <div
      className={cn(
        card
          ? "rounded-card bg-card shadow-card transition-shadow duration-150 hover:shadow-card-hover"
          : "-mx-2 border-b border-border last:border-b-0",
        current && "ring-[1.5px] ring-primary",
      )}
      data-current={current || undefined}
    >
      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-expanded={open}
          onClick={toggle}
          className={cn(
            "flex min-w-0 flex-1 items-center gap-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring",
            card ? "rounded-card px-4 py-3" : "rounded-lg px-2 py-2.5 hover:bg-secondary/50",
          )}
        >
          {card ? (
            // The panel is narrow, so the title has the first line to itself and the strip shares the second.
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-3">
                <span className="min-w-0 flex-1 truncate text-sm font-medium">{job.title}</span>
                {job.proof?.length ? (
                  <ProofCount proof={job.proof} />
                ) : (
                  <span className="text-xs text-muted-foreground">{job.sourceLabel}</span>
                )}
              </span>
              <span className="mt-0.5 flex items-center gap-3">
                <span className="min-w-0 flex-1 truncate text-[13px] text-muted-foreground">
                  {where}
                </span>
                {job.proof?.length ? <ProofStrip proof={job.proof} small /> : null}
              </span>
              {job.note && (
                <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                  {job.note}
                </span>
              )}
            </span>
          ) : (
            <>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{job.title}</span>
                <span className="block truncate text-[13px] text-muted-foreground">{where}</span>
                {about && (
                  <span className="block truncate text-xs text-muted-foreground">{about}</span>
                )}
                {job.note && (
                  <span className="block truncate text-xs text-muted-foreground">{job.note}</span>
                )}
              </span>
              {marks}
              {job.proof?.length ? (
                <>
                  <ProofStrip proof={job.proof} />
                  <ProofCount proof={job.proof} />
                </>
              ) : (
                !job.searches && (
                  <span className="text-xs text-muted-foreground">{job.sourceLabel}</span>
                )
              )}
            </>
          )}
          <ChevronDownIcon
            aria-hidden="true"
            className={cn(
              "size-4 flex-none text-muted-foreground transition-transform duration-150",
              open && "rotate-180",
            )}
          />
        </button>
        {job.pinned !== undefined && <PinToggle jobId={job.jobId} pinned={job.pinned} />}
      </div>
      {open && (
        <div className={cn("pb-3", card ? "px-4" : "px-2")}>
          {loaded === undefined || loading ? (
            <p role="status" className="shimmer text-[13px] text-muted-foreground">
              Opening the job
            </p>
          ) : (
            <JobDetails jobId={job.jobId} job={loaded} changed={read} />
          )}
        </div>
      )}
    </div>
  )
}
