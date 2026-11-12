import type { z } from "zod"

import { ProofCount, ProofStrip } from "@/components/proof"
import type { findJobsResult, pickJobsResult } from "@/lib/skills/results"

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

export function FindJobsCard({ result }: { result: z.infer<typeof findJobsResult> }) {
  const { search, titles, found, fresh, failed } = result
  return (
    <section className="rounded-card px-4 py-3.5 shadow-card">
      <header className="flex items-center gap-2.5">
        <h3 className="min-w-0 flex-1 truncate text-sm font-medium">{search}</h3>
        <span className="text-[13px] text-muted tabular-nums">
          {count(found, "posting", "postings")} · {fresh} new
        </span>
      </header>
      <p className="mt-1 text-[13px] text-muted">{titles.join(", ")}</p>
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

/** One match as a row that opens its posting on the board it came from, which is the credit the boards ask for. */
export function MatchRow({ match }: { match: z.infer<typeof pickJobsResult>["matches"][number] }) {
  return (
    <a
      href={match.url}
      target="_blank"
      rel="noreferrer"
      className="-mx-2 flex items-center gap-3 rounded-lg border-b border-line px-2 py-2.5 outline-none last:border-b-0 hover:bg-sunk/50 focus-visible:shadow-focus"
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium">{match.title}</span>
        <span className="block truncate text-[13px] text-muted">
          {[match.company, match.location].filter(Boolean).join(" · ")}
        </span>
      </span>
      {match.proof?.length ? (
        <>
          <ProofStrip proof={match.proof} />
          <ProofCount proof={match.proof} />
        </>
      ) : (
        <span className="text-xs text-muted capitalize">{match.source}</span>
      )}
    </a>
  )
}

export function PickJobsCard({ result }: { result: z.infer<typeof pickJobsResult> }) {
  const { search, matches } = result
  return (
    <section className="rounded-card px-4 pt-3.5 pb-1.5 shadow-card">
      <header className="flex items-center gap-2.5 pb-1">
        <h3 className="min-w-0 flex-1 truncate text-sm font-medium">{search}</h3>
        <span className="text-[13px] text-muted">
          {matches.length ? `Top ${matches.length}` : "No postings yet"}
        </span>
      </header>
      {matches.map((match) => (
        <MatchRow key={match.jobId} match={match} />
      ))}
    </section>
  )
}
