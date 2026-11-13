import type { z } from "zod"

import { JobRow } from "./job-row"
import { dayOf, fromMatch } from "./job-path"
import type { findJobsResult, pickJobsResult, readPostingResult } from "@/lib/skills/results"

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

export function FindJobsCard({ result }: { result: z.infer<typeof findJobsResult> }) {
  const { search, titles, found, fresh, failed } = result
  return (
    <section className="rounded-card px-4 py-3.5 shadow-card">
      <header className="flex items-center gap-2.5">
        <h3 className="min-w-0 flex-1 truncate text-sm font-medium">{search}</h3>
        <span className="text-[13px] text-muted-foreground tabular-nums">
          {count(found, "posting", "postings")} · {fresh} new
        </span>
      </header>
      <p className="mt-1 text-[13px] text-muted-foreground">{titles.join(", ")}</p>
      {failed.length > 0 && (
        <ul className="mt-3 rounded-xl bg-open-wash px-3 py-2 text-[13px] text-open-ink">
          {failed.map(({ source, reason }) => (
            <li key={source}>
              <span className="font-medium capitalize">{source}</span>: {reason}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export function PickJobsCard({ result }: { result: z.infer<typeof pickJobsResult> }) {
  const { search, matches } = result
  return (
    <section className="rounded-card px-4 pt-3.5 pb-1.5 shadow-card">
      <header className="flex items-center gap-2.5 pb-1">
        <h3 className="min-w-0 flex-1 truncate text-sm font-medium">{search}</h3>
        <span className="text-[13px] text-muted-foreground">
          {matches.length ? `Top ${matches.length}` : "No postings yet"}
        </span>
      </header>
      {matches.map((match) => (
        <JobRow key={match.jobId} job={fromMatch(match)} />
      ))}
    </section>
  )
}

/**
 * A job the user added, as the row every list shows it in, with its buttons. One Provenfit already had says
 * when and by what it was found, and nothing was spent on it.
 */
export function ReadPostingCard({ result }: { result: z.infer<typeof readPostingResult> }) {
  const { jobId, title, company, location, remote, closed, found } = result
  return (
    <section className="rounded-card px-4 pt-3 pb-1.5 shadow-card">
      {found && (
        <p className="text-[13px] text-muted-foreground">
          {found.by.length
            ? `Found ${dayOf(found.at)} by ${found.by.join(", ")}`
            : `Added ${dayOf(found.at)}`}
        </p>
      )}
      <JobRow
        job={{
          jobId,
          title,
          company,
          location: location || (remote ? "Remote" : ""),
          proof: null,
          note: null,
          sourceLabel: "Added by you",
          closed,
        }}
      />
    </section>
  )
}
