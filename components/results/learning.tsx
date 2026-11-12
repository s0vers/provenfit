import type { z } from "zod"

import { ProofCount, ProofStrip } from "@/components/proof"
import type { askGapsResult, learnFromFeedbackResult, reevaluateResult } from "@/lib/skills/results"

/** A posting the user turned down, and the learning proposed from their reason, if one was. */
export function LearnFromFeedbackCard({
  result,
}: {
  result: z.infer<typeof learnFromFeedbackResult>
}) {
  const { title, company, reason, proposed } = result
  return (
    <section className="rounded-card px-4 py-3.5 shadow-card">
      <header className="flex items-center gap-2.5">
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-medium">{title}</h3>
          <p className="truncate text-[13px] text-muted-foreground">{company}</p>
        </div>
        <span className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
          Not a fit
        </span>
      </header>
      {reason && <p className="mt-2 text-sm">{reason}</p>}
      {proposed && (
        // Amber, because it is waiting on the user: it does nothing until they accept it under Needs you.
        <div className="mt-3 rounded-xl bg-open-wash px-3 py-2.5 text-[13px] text-open-ink">
          <h4 className="font-medium">{proposed.statement}</h4>
          <p className="opacity-80">{proposed.terms.join(", ")}</p>
        </div>
      )}
    </section>
  )
}

export function AskGapsCard({ result }: { result: z.infer<typeof askGapsResult> }) {
  return (
    <section className="rounded-card px-4 pt-3.5 pb-1.5 shadow-card">
      <h3 className="pb-1.5 text-sm font-medium">
        {result.questions.length ? "Open in your reviews" : "Nothing is open in your reviews"}
      </h3>
      {result.questions.map((question) => (
        <div
          key={question.id}
          className="flex items-center gap-3 border-t border-border py-2.5 text-sm"
        >
          <span className="min-w-0 flex-1">{question.requirement}</span>
          <span className="text-[13px] text-muted-foreground tabular-nums">
            {question.askedBy} {question.askedBy === 1 ? "job" : "jobs"}
          </span>
        </div>
      ))}
    </section>
  )
}

export function ReevaluateCard({ result }: { result: z.infer<typeof reevaluateResult> }) {
  const { searches, stale, reviewed } = result
  return (
    <section className="rounded-card px-4 pt-3.5 pb-1.5 shadow-card">
      <header className="flex items-center gap-2.5 pb-1.5">
        <h3 className="min-w-0 flex-1 text-sm font-medium">
          {searches} {searches === 1 ? "search" : "searches"} ranked again
        </h3>
        {stale > 0 && (
          <span className="rounded-full bg-open-wash px-2.5 py-0.5 text-xs font-medium text-open-ink tabular-nums">
            {stale} {stale === 1 ? "review" : "reviews"} out of date
          </span>
        )}
      </header>
      {reviewed.map((one, index) => (
        <div key={index} className="flex items-center gap-3 border-t border-border py-2.5">
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{one.title}</span>
            <span className="block truncate text-[13px] text-muted-foreground">{one.company}</span>
          </span>
          <ProofStrip proof={one.proof} />
          <ProofCount proof={one.proof} />
        </div>
      ))}
    </section>
  )
}
