import type { z } from "zod"

import { ProofCount, ProofStrip, StatusTag } from "@/components/proof"
import { JobActions } from "@/components/results/job-actions"
import type { reviewJobResult } from "@/lib/skills/results"

type Review = z.infer<typeof reviewJobResult>

/**
 * What a review found: its summary, then every requirement with its status and, when proven, the fact and
 * document that prove it. The card below and a job opened in place both show a review through this.
 */
export function ReviewFindings({
  summary,
  requirements,
}: Pick<Review, "summary" | "requirements">) {
  return (
    <>
      <p className="py-2 text-sm">{summary}</p>
      <ul>
        {requirements.map((one, index) => (
          <li key={index} className="flex items-start gap-3 border-t border-border py-2.5">
            <StatusTag status={one.status} />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">{one.text}</p>
              {one.evidence.length ? (
                one.evidence.map((fact) => (
                  <p key={fact.factId} className="text-[13px] text-muted-foreground">
                    {fact.text} <span className="whitespace-nowrap">· {fact.source.name}</span>
                  </p>
                ))
              ) : (
                <p className="text-[13px] text-muted-foreground">{one.reason}</p>
              )}
            </div>
          </li>
        ))}
      </ul>
    </>
  )
}

/** A review as a card of its own: the job it is about, what was found, and what to do next. */
export function ReviewJobCard({ result }: { result: Review }) {
  const { search, jobId, title, company, location, url, summary, requirements } = result
  const proof = requirements.map((one) => one.status)
  return (
    <section className="rounded-card px-4 pt-3.5 pb-1.5 shadow-card">
      <header className="flex items-center gap-3 pb-1">
        <a
          href={url}
          target="_blank"
          rel="noreferrer"
          className="min-w-0 flex-1 rounded outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          <h3 className="truncate text-sm font-medium">{title}</h3>
          <p className="truncate text-[13px] text-muted-foreground">
            {[company, location].filter(Boolean).join(" · ")}
          </p>
        </a>
        {proof.length > 0 && (
          <>
            <ProofStrip proof={proof} large />
            <ProofCount proof={proof} />
          </>
        )}
      </header>
      <ReviewFindings summary={summary} requirements={requirements} />
      {/* What to do with the job now that it is reviewed, without typing or leaving the conversation. */}
      {search && (
        <div className="border-t border-border py-2.5">
          <JobActions search={search} job={{ id: jobId, title, company }} reviewed />
        </div>
      )}
    </section>
  )
}
