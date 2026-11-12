import type { z } from "zod"

import { stageNames } from "@/lib/applications/stages"
import type { interviewPrepResult, trackApplicationResult } from "@/lib/skills/results"

export function TrackApplicationCard({
  result,
}: {
  result: z.infer<typeof trackApplicationResult>
}) {
  return (
    <section className="flex items-center gap-2.5 rounded-card px-4 py-3.5 shadow-card">
      <div className="min-w-0 flex-1">
        <h3 className="truncate text-sm font-medium">{result.title}</h3>
        <p className="truncate text-[13px] text-muted-foreground">{result.company}</p>
      </div>
      <span className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-medium">
        {stageNames[result.stage]}
      </span>
    </section>
  )
}

/** Likely questions for one job, each with what the user can say from their facts, or marked open. */
export function InterviewPrepCard({ result }: { result: z.infer<typeof interviewPrepResult> }) {
  const { title, company, questions } = result
  return (
    <section className="rounded-card px-4 pt-3.5 pb-1.5 shadow-card">
      <header className="pb-1.5">
        <h3 className="truncate text-sm font-medium">Interview prep</h3>
        <p className="truncate text-[13px] text-muted-foreground">
          {title} · {company}
        </p>
      </header>
      <ol>
        {questions.map((one, index) => (
          <li key={index} className="border-t border-border py-3">
            <div className="flex items-start gap-3">
              <p className="min-w-0 flex-1 text-sm font-medium">{one.question}</p>
              {one.points.length === 0 && (
                // Amber, because it is open: nothing in the user's facts answers it yet.
                <span className="rounded-full bg-open-wash px-2.5 py-0.5 text-xs font-medium text-open-ink">
                  open
                </span>
              )}
            </div>
            {one.about && <p className="text-[13px] text-muted-foreground">{one.about}</p>}
            {one.points.length > 0 && (
              <ul className="mt-1.5 flex flex-col gap-1">
                {one.points.map((point, position) => (
                  <li
                    key={position}
                    className="text-sm"
                    title={point.evidence
                      .map((fact) => `${fact.text} (${fact.source.name})`)
                      .join("\n")}
                  >
                    {point.text}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ol>
    </section>
  )
}
