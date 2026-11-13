"use client"

import { useState, useTransition } from "react"

import { loadJobs } from "@/app/actions"
import type { JobRowData } from "@/components/results/job-path"
import { JobRow } from "@/components/results/job-row"
import { Button } from "@/components/ui/button"
import type { JobCursor, JobFilters, JobListRow } from "@/lib/jobs/list"

const rowOf = (row: JobListRow): JobRowData => ({
  ...row,
  unfit: row.shelf === "unfit",
})

/**
 * The jobs on one shelf, the first page drawn on the server and each next page fetched by More. A job a rerank
 * moved across the last row is not shown twice.
 */
export function JobList({
  filters,
  first,
}: {
  filters: JobFilters
  first: { rows: JobListRow[]; next: JobCursor | null }
}) {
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
          <JobRow key={row.jobId} job={rowOf(row)} />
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
