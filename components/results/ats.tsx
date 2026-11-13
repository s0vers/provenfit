import { Badge } from "@/components/ui/badge"
import type { z } from "zod"

import { documentNames } from "@/lib/applications/document"

import type { atsCheckResult } from "@/lib/skills/results"

function Terms({ label, terms }: { label: string; terms: string[] }) {
  if (!terms.length) return null
  return (
    <div className="border-t border-border py-2.5">
      <h4 className="mb-1.5 text-xs font-medium text-muted-foreground">{label}</h4>
      <ul className="flex flex-wrap gap-1.5">
        {terms.map((term) => (
          <li key={term}>
            <Badge variant="secondary">{term}</Badge>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Which of a posting's terms a document contains. A missing term is split by whether a fact could back it. */
export function AtsCheckCard({ result }: { result: z.infer<typeof atsCheckResult> }) {
  const { title, company, document, found, total, keywords } = result
  const pick = (wanted: (one: (typeof keywords)[number]) => boolean) =>
    keywords.filter(wanted).map((one) => one.term)
  return (
    <section className="rounded-card px-4 pt-3.5 pb-1 shadow-card">
      <header className="flex items-center gap-2.5 pb-2.5">
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-medium">ATS check · {documentNames[document]}</h3>
          <p className="truncate text-[13px] text-muted-foreground">
            {title} · {company}
          </p>
        </div>
        <Badge variant="secondary" className="tabular-nums">
          {found} of {total} terms
        </Badge>
      </header>
      <Terms label="Missing, and in your facts" terms={pick((one) => !one.found && one.inFacts)} />
      <Terms label="Missing" terms={pick((one) => !one.found && !one.inFacts)} />
      <Terms label="Found" terms={pick((one) => one.found)} />
    </section>
  )
}
