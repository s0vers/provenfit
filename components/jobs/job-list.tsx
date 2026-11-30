"use client"

import { createContext, use, useEffect, useState, useTransition, type ReactNode } from "react"

import { loadJobs, sawJobs } from "@/app/actions"
import { isNewSince } from "@/components/results/job-path"
import { JobRow } from "@/components/results/job-row"
import { Button } from "@/components/ui/button"
import type { JobCursor, JobFilters, JobListRow } from "@/lib/jobs/list"

const SeenAt = createContext<string | null>(null)

export function NewSince({
  seenAt,
  loadedAt,
  children,
}: {
  seenAt: string | null
  loadedAt: string
  children: ReactNode
}) {
  const [since] = useState(seenAt)
  useEffect(() => {
    void sawJobs(loadedAt)
  }, [loadedAt])
  return <SeenAt value={since}>{children}</SeenAt>
}

export function JobList({
  filters,
  first,
}: {
  filters: JobFilters
  first: { rows: JobListRow[]; next: JobCursor | null }
}) {
  const since = use(SeenAt)
  const [rows, setRows] = useState(first.rows)
  const [next, setNext] = useState(first.next)
  const [loading, load] = useTransition()
  const more = () =>
    load(async () => {
      const page = await loadJobs(filters, next)
      setRows((shown) => {
        const seen = new Set(shown.map((row) => row.jobId))
        return [...shown, ...page.rows.filter((row) => !seen.has(row.jobId))]
      })
      setNext(page.next)
    })

  return (
    <>
      <section aria-label="Job list" className="rounded-card px-4 py-1 shadow-card">
        {rows.map((row) => (
          <JobRow
            key={row.jobId}
            job={{
              ...row,
              unfit: row.shelf === "unfit",
              canApply: row.canApply,
              applyReason: row.shelf === "elsewhere" ? row.applyReason : null,
              fresh: isNewSince(row.firstSeenAt, since),
            }}
          />
        ))}
      </section>
      {next && (
        <Button variant="secondary" className="self-center" disabled={loading} onClick={more}>
          {loading ? "Loading" : "More"}
        </Button>
      )}
    </>
  )
}
