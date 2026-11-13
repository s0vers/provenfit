import type { z } from "zod"

import { ProofCount, ProofStrip } from "@/components/proof"
import type { dailySearchResult } from "@/lib/skills/results"

import { JobRow } from "./job-row"

/**
 * The report of a run of every saved search: what each found and which postings it reviewed. Each reviewed job
 * opens in place like any job row; a report stored before reports named their jobs shows them as plain rows.
 */
export function DailySearchCard({ result }: { result: z.infer<typeof dailySearchResult> }) {
  const { searches, stopped } = result
  return (
    <section className="rounded-card px-4 pt-3.5 pb-1.5 shadow-card">
      {searches.length === 0 && <h3 className="pb-2 text-sm font-medium">No saved searches</h3>}
      {searches.map((search) => (
        <div key={search.name} className="border-border pb-1.5 not-first:border-t not-first:pt-3">
          <header className="flex items-center gap-2.5 pb-1">
            <h3 className="min-w-0 flex-1 truncate text-sm font-medium">{search.name}</h3>
            <span className="text-[13px] text-muted-foreground tabular-nums">
              {search.found} {search.found === 1 ? "posting" : "postings"} · {search.fresh} new
            </span>
          </header>
          {search.reviewed.map((one, index) =>
            one.jobId ? (
              <div key={one.jobId} className="border-t border-border">
                <JobRow
                  job={{
                    jobId: one.jobId,
                    title: one.title,
                    company: one.company,
                    location: "",
                    proof: one.proof,
                    note: null,
                  }}
                />
              </div>
            ) : (
              <div key={index} className="flex items-center gap-3 border-t border-border py-2.5">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{one.title}</span>
                  <span className="block truncate text-[13px] text-muted-foreground">
                    {one.company}
                  </span>
                </span>
                <ProofStrip proof={one.proof} />
                <ProofCount proof={one.proof} />
              </div>
            ),
          )}
        </div>
      ))}
      {stopped && (
        <p className="mb-2 rounded-xl bg-open-wash px-3 py-2 text-[13px] text-open-ink">
          Reviews stopped: {stopped}
        </p>
      )}
    </section>
  )
}
