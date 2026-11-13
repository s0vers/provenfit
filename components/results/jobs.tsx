import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import type { z } from "zod"

import { MatchRow } from "./job-row"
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
        <MatchRow key={match.jobId} match={match} search={search} />
      ))}
    </section>
  )
}

/** A posting the user added themselves, as it was read. */
export function ReadPostingCard({ result }: { result: z.infer<typeof readPostingResult> }) {
  const { title, company, location, remote, salary, url, closed } = result
  const details = [company, location || (remote ? "Remote" : ""), salary].filter(Boolean)
  return (
    <section className="rounded-card px-4 py-3.5 shadow-card">
      <header className="flex items-center gap-2.5">
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-medium">{title}</h3>
          <p className="truncate text-[13px] text-muted-foreground">{details.join(" · ")}</p>
        </div>
        {closed && <Badge className="bg-open-wash text-open-ink">Closed</Badge>}
        {url && (
          <Button
            size="sm"
            variant="secondary"
            nativeButton={false}
            render={<a href={url} target="_blank" rel="noreferrer" />}
          >
            Posting
          </Button>
        )}
      </header>
    </section>
  )
}
