type Status = "met" | "partial" | "missing"

type Requirement = {
  importance: "must" | "nice"
  text: string
  status: Status
  evidence: { source: string; quote: string }[]
  note?: string
}

const statusStyle: Record<
  Status,
  { label: string; className: string; mark: string }
> = {
  met: { label: "Met", className: "text-met", mark: "bg-met border-met" },
  partial: {
    label: "Partial",
    className: "text-partial",
    mark: "border-partial bg-[linear-gradient(90deg,var(--partial)_50%,transparent_50%)]",
  },
  missing: {
    label: "Missing",
    className: "text-missing",
    mark: "border-missing",
  },
}

const requirements: Requirement[] = [
  {
    importance: "must",
    text: "5+ years building React applications",
    status: "met",
    evidence: [
      {
        source: "Ledgerly, Mar 2022 to present",
        quote:
          "Led the migration of a 140-screen billing dashboard to Next.js App Router",
      },
      {
        source: "Brightpath Analytics, 2019 to 2022",
        quote:
          "Built real-time analytics dashboards with React, TypeScript, D3",
      },
    ],
  },
  {
    importance: "must",
    text: "Accessibility to WCAG 2.1 AA",
    status: "met",
    evidence: [
      {
        source: "Brightpath Analytics",
        quote:
          "Partnered with design to reach WCAG 2.1 AA across the product, closing 140 accessibility issues",
      },
    ],
  },
  {
    importance: "nice",
    text: "Payments or billing products",
    status: "partial",
    evidence: [{ source: "Ledgerly", quote: "140-screen billing dashboard" }],
    note: "Billing screens, not payment systems.",
  },
  {
    importance: "nice",
    text: "Go for backend services",
    status: "missing",
    evidence: [],
    note: "No fact mentions Go. The letter will not claim it.",
  },
]

export function ReviewCard() {
  return (
    <figure className="select-none">
      <div
        role="img"
        aria-label="Illustration of a Provenfit fit review. Jordan Rivera, a fictional frontend engineer, against a Senior Frontend Engineer posting. Two must-have requirements are met with quoted evidence from the resume, a billing requirement is partial, and Go experience is missing and will not be claimed."
        className="border-rule rounded-lg border bg-card font-sans text-[0.8125rem] leading-snug shadow-[var(--card-shadow)]"
      >
        <div className="border-rule flex items-start justify-between gap-4 border-b px-4 py-3.5 sm:px-5">
          <div>
            <p className="text-[0.9375rem] font-semibold">
              Senior Frontend Engineer
            </p>
            <p className="mt-0.5 text-muted">Fernhill · Remote, US</p>
          </div>
          <p className="border-rule-strong shrink-0 rounded border px-2 py-0.5 text-xs font-medium">
            Good fit
          </p>
        </div>
        <ol className="divide-rule divide-y">
          {requirements.map((r) => {
            const s = statusStyle[r.status]
            return (
              <li key={r.text} className="px-4 py-3 sm:px-5">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="font-medium">{r.text}</p>
                  <p
                    className={`flex shrink-0 items-center gap-1.5 text-xs font-medium ${s.className}`}
                  >
                    <span className={`size-2 rounded-full border ${s.mark}`} />
                    {s.label}
                  </p>
                </div>
                <p className="mt-0.5 text-xs text-muted">
                  {r.importance === "must" ? "Must have" : "Nice to have"}
                </p>
                {r.evidence.map((e) => (
                  <blockquote
                    key={e.quote}
                    className="border-rule-strong mt-2 border-l-2 pl-2.5"
                  >
                    <p>{e.quote}</p>
                    <cite className="mt-0.5 block font-mono text-[0.6875rem] text-muted not-italic">
                      {e.source}
                    </cite>
                  </blockquote>
                ))}
                {r.note && <p className="mt-2 text-muted">{r.note}</p>}
              </li>
            )
          })}
        </ol>
      </div>
      <figcaption className="mt-3 font-mono text-[0.6875rem] leading-relaxed text-muted">
        Illustration. Jordan Rivera is the fictional sample profile
        Provenfit&apos;s own tests run on.
      </figcaption>
    </figure>
  )
}
