import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import type { z } from "zod"

import { ProofCount, ProofStrip } from "@/components/proof"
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

/** One match as a row that opens its posting on the board it came from, which is the credit the boards ask for. */
export function MatchRow({
  match,
  card,
}: {
  match: z.infer<typeof pickJobsResult>["matches"][number]
  /** In the Today panel each job is a card of its own; inside a result card it is a row of that card. */
  card?: boolean
}) {
  // A posting pasted as text has no page to open, so its row is not a link.
  const Row = match.url ? "a" : "div"
  const where = [match.company, match.location].filter(Boolean).join(" · ")
  // The panel is narrow, so the title has the first line to itself and the strip shares the second.
  if (card)
    return (
      <Row
        {...(match.url && { href: match.url, target: "_blank", rel: "noreferrer" })}
        className="block rounded-card bg-card px-4 py-3 shadow-card transition-shadow duration-150 outline-none hover:shadow-card-hover focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex items-center gap-3">
          <span className="min-w-0 flex-1 truncate text-sm font-medium">{match.title}</span>
          {match.proof?.length ? (
            <ProofCount proof={match.proof} />
          ) : (
            <span className="text-xs text-muted-foreground capitalize">{match.source}</span>
          )}
        </span>
        <span className="mt-0.5 flex items-center gap-3">
          <span className="min-w-0 flex-1 truncate text-[13px] text-muted-foreground">{where}</span>
          {match.proof?.length ? <ProofStrip proof={match.proof} small /> : null}
        </span>
        {match.note && (
          <span className="mt-0.5 block truncate text-xs text-muted-foreground">{match.note}</span>
        )}
      </Row>
    )
  return (
    <Row
      {...(match.url && { href: match.url, target: "_blank", rel: "noreferrer" })}
      className="-mx-2 flex items-center gap-3 rounded-lg border-b border-border px-2 py-2.5 outline-none last:border-b-0 hover:bg-secondary/50 focus-visible:ring-2 focus-visible:ring-ring"
    >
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
    </Row>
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
        <MatchRow key={match.jobId} match={match} />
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
