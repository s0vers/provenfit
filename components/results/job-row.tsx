"use client"

import { ChevronDownIcon } from "lucide-react"
import Link from "next/link"
import { useState, useTransition } from "react"
import type { z } from "zod"

import { loadJob, type LoadedJob } from "@/app/actions"
import { ProofCount, ProofStrip, StatusTag } from "@/components/proof"
import { Button } from "@/components/ui/button"
import { pdfPath, type DocumentKind } from "@/lib/applications/document"
import type { pickJobsResult } from "@/lib/skills/results"
import { cn } from "@/lib/utils"

import { JobActions, jobPath } from "./job-actions"

const documentNames: Record<DocumentKind, string> = {
  resume: "Resume",
  cv: "CV",
  cover_letter: "Cover letter",
}

/** What opens under a job when it is clicked: what matches and what does not, what is written, what to do. */
function JobDetails({ search, jobId, job }: { search: string; jobId: string; job: LoadedJob }) {
  if (!job)
    return <p className="text-[13px] text-muted-foreground">This job is no longer stored.</p>
  return (
    <div className="flex flex-col gap-3">
      {job.review ? (
        <>
          <p className="text-sm">{job.review.summary}</p>
          <ul>
            {job.review.requirements.map((one, index) => (
              <li key={index} className="flex items-start gap-3 border-t border-border py-2">
                <StatusTag status={one.status} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{one.text}</p>
                  <p className="text-[13px] text-muted-foreground">
                    {one.evidence.length
                      ? one.evidence.map((fact) => fact.text).join(" ")
                      : one.reason}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </>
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
      <JobActions
        search={search}
        job={{ id: jobId, title: job.title, company: job.company }}
        reviewed={job.review !== null}
      />
      <div className="flex flex-wrap gap-1.5">
        {job.written.map((kind) => (
          <Button
            key={kind}
            size="xs"
            variant="outline"
            nativeButton={false}
            render={<a href={pdfPath(search, jobId, kind)} target="_blank" rel="noreferrer" />}
          >
            {documentNames[kind]} PDF
          </Button>
        ))}
        {job.url && (
          <Button
            size="xs"
            variant="outline"
            nativeButton={false}
            render={<a href={job.url} target="_blank" rel="noreferrer" />}
          >
            Open the posting
          </Button>
        )}
        <Button
          size="xs"
          variant="outline"
          nativeButton={false}
          render={<Link href={jobPath(search, jobId)} />}
        >
          Open as a page
        </Button>
      </div>
    </div>
  )
}

/**
 * One match as a row that opens in place. Clicking it shows the job's details right there, in the
 * conversation or the panel it is in, so looking closer at a job never means leaving what the user was doing.
 */
export function MatchRow({
  match,
  search,
  card,
}: {
  match: z.infer<typeof pickJobsResult>["matches"][number]
  /** The search the match belongs to, which with its id names the job. */
  search: string
  /** In the Today panel each job is a card of its own; inside a result card it is a row of that card. */
  card?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [job, setJob] = useState<LoadedJob | undefined>()
  const [loading, load] = useTransition()
  const where = [match.company, match.location].filter(Boolean).join(" · ")
  const toggle = () => {
    setOpen(!open)
    // Read when first opened, and again each time, since a review or a resume may have been made since.
    if (!open) load(async () => setJob(await loadJob(search, match.jobId)))
  }

  return (
    <div
      className={cn(
        card
          ? "rounded-card bg-card shadow-card transition-shadow duration-150 hover:shadow-card-hover"
          : "-mx-2 border-b border-border last:border-b-0",
      )}
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={toggle}
        className={cn(
          "flex w-full items-center gap-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring",
          card ? "rounded-card px-4 py-3" : "rounded-lg px-2 py-2.5 hover:bg-secondary/50",
        )}
      >
        {card ? (
          // The panel is narrow, so the title has the first line to itself and the strip shares the second.
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-3">
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{match.title}</span>
              {match.proof?.length ? (
                <ProofCount proof={match.proof} />
              ) : (
                <span className="text-xs text-muted-foreground capitalize">{match.source}</span>
              )}
            </span>
            <span className="mt-0.5 flex items-center gap-3">
              <span className="min-w-0 flex-1 truncate text-[13px] text-muted-foreground">
                {where}
              </span>
              {match.proof?.length ? <ProofStrip proof={match.proof} small /> : null}
            </span>
            {match.note && (
              <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                {match.note}
              </span>
            )}
          </span>
        ) : (
          <>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{match.title}</span>
              <span className="block truncate text-[13px] text-muted-foreground">{where}</span>
              {match.note && (
                <span className="block truncate text-xs text-muted-foreground">{match.note}</span>
              )}
            </span>
            {match.proof?.length ? (
              <>
                <ProofStrip proof={match.proof} />
                <ProofCount proof={match.proof} />
              </>
            ) : (
              <span className="text-xs text-muted-foreground capitalize">{match.source}</span>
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
      {open && (
        <div className={cn("pb-3", card ? "px-4" : "px-2")}>
          {job === undefined || loading ? (
            <p role="status" className="shimmer text-[13px] text-muted-foreground">
              Opening the job
            </p>
          ) : (
            <JobDetails search={search} jobId={match.jobId} job={job} />
          )}
        </div>
      )}
    </div>
  )
}
