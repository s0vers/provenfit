// Drawings of the app's own interface, built from the same tokens and shapes the app uses, with a made-up
// candidate. They are pictures, not controls: each sits in a figure with a text description, and its contents are
// hidden from assistive technology.

type Status = "proven" | "open" | "missing"

const segment: Record<Status, string> = {
  proven: "bg-proof-strip",
  open: "bg-open",
  missing: "bg-missing",
}
const tag: Record<Status, string> = {
  proven: "bg-proof-wash text-proof-ink",
  open: "bg-open-wash text-open-ink",
  missing: "bg-sunk text-muted",
}

/** One segment per requirement: evergreen when proven, amber when open, grey when missing. */
export function ProofStrip({ proof, large }: { proof: Status[]; large?: boolean }) {
  return (
    <span className="flex flex-none gap-0.5">
      {proof.map((status, index) => (
        <span
          key={index}
          className={`${segment[status]} ${large ? "h-2 w-6 rounded sm:w-7.5" : "h-1.5 w-4 rounded-sm sm:w-5.5"}`}
        />
      ))}
    </span>
  )
}

function StatusTag({ status }: { status: Status }) {
  return (
    <span
      className={`${tag[status]} inline-block min-w-16 flex-none rounded-full px-2.5 py-0.5 text-center text-xs font-medium`}
    >
      {status}
    </span>
  )
}

function Count({ proof }: { proof: Status[] }) {
  const proven = proof.filter((status) => status === "proven").length
  return (
    <span
      className={`${proven === proof.length ? tag.proven : tag.open} flex-none rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap tabular-nums`}
    >
      {proven} of {proof.length}
    </span>
  )
}

function Check({ className }: { className: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4.5 10.5l3.800 3.800L15.500 6.500" />
    </svg>
  )
}

function AgentMark() {
  return (
    <span className="bg-proof -mt-0.5 grid size-7 flex-none place-items-center rounded-full text-white">
      <Check className="size-4" />
    </span>
  )
}

const requirements: { status: Status; text: string; proof: string }[] = [
  {
    status: "proven",
    text: "Design system ownership",
    proof: "Led the design system at Ledgerly used by six product teams. · resume.pdf",
  },
  {
    status: "proven",
    text: "Mentoring engineers",
    proof: "Mentored three mid-level engineers at Ledgerly. · resume.pdf",
  },
  {
    status: "proven",
    text: "React and TypeScript",
    proof: "Built quill-ui, a React component library in TypeScript. · GitHub",
  },
  { status: "open", text: "GraphQL", proof: "No fact mentions GraphQL." },
]

/** The evidence table: every requirement with its status and the fact and document behind it. */
function Evidence({ rows = requirements }: { rows?: typeof requirements }) {
  return (
    <ul>
      {rows.map((one) => (
        <li key={one.text} className="border-line flex items-start gap-3 border-t py-2.5">
          <StatusTag status={one.status} />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">{one.text}</p>
            <p className="text-[13px] text-muted">{one.proof}</p>
          </div>
        </li>
      ))}
    </ul>
  )
}

const card = "bg-pane rounded-card shadow-card"
const pill = "flex h-9 items-center rounded-full px-4 text-sm font-medium"

const matches: { company: string; title: string; proof: Status[] }[] = [
  {
    company: "Quillstack",
    title: "Senior Frontend Engineer",
    proof: ["proven", "proven", "proven", "proven"],
  },
  {
    company: "Lumen Ledger",
    title: "Design Systems Engineer",
    proof: ["proven", "proven", "proven", "open"],
  },
  {
    company: "Ottervale",
    title: "Full Stack Engineer",
    proof: ["proven", "proven", "open", "missing"],
  },
]

/**
 * The app as it opens: the conversation in the middle and the Today panel beside it. On a narrow screen only the
 * conversation shows, as in the app.
 */
export function ShellPreview() {
  const proven: Status[] = ["proven", "proven", "proven", "proven"]
  return (
    <figure
      role="img"
      aria-label="Provenfit's main screen for a made-up frontend engineer. A conversation shows a job review with three of four requirements proven, each with the fact behind it. The candidate replies that they used GraphQL, and the review becomes fully proven. A side panel lists today's matches with their proof."
      className="rounded-pane bg-canvas shadow-raised flex gap-2 p-2 text-left text-sm leading-normal sm:gap-2.5 sm:p-2.5"
    >
      <div aria-hidden="true" className="contents">
        <div className="bg-pane shadow-raised flex min-w-0 flex-1 flex-col rounded-[18px]">
          <div className="border-line flex items-center gap-3 border-b px-4 py-3.5 sm:px-6">
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold tracking-tight sm:text-lg">
                Senior Frontend Engineer
              </p>
              <p className="truncate text-[13px] text-muted">Quillstack · Remote</p>
            </div>
            <span className="max-sm:hidden">
              <ProofStrip proof={proven} large />
            </span>
            <Count proof={proven} />
          </div>
          <div className="mx-auto flex w-full max-w-190 flex-col gap-5 px-4 py-5 sm:px-6 sm:py-6">
            <div className="flex gap-3.5">
              <AgentMark />
              <div className="min-w-0 flex-1">
                <p className="text-[15px]">Three of four requirements are proven. One is open.</p>
                <div className={`${card} mt-3 px-4 pt-1`}>
                  <Evidence />
                </div>
              </div>
            </div>
            <p className="bg-proof max-w-[85%] self-end rounded-[20px_20px_6px_20px] px-4.5 py-2.5 text-[15px] text-white">
              I used GraphQL at Ledgerly for two years
            </p>
            <div className="flex gap-3.5">
              <AgentMark />
              <div className="min-w-0 flex-1">
                <p className="text-[15px]">
                  Saved as a fact. This job is now fully proven, and four others moved up.
                </p>
                <div className="mt-3.5 flex flex-wrap gap-2">
                  <span className={`${pill} bg-proof text-white`}>Write resume</span>
                  <span className={`${pill} bg-sunk`}>Cover letter</span>
                  <span className={`${pill} bg-sunk max-sm:hidden`}>Interview prep</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="bg-pane shadow-raised hidden w-80 flex-none flex-col rounded-[18px] p-5 lg:flex">
          <p className="mb-3.5 text-lg font-semibold tracking-tight">Today</p>
          <div className="flex gap-2">
            {[
              ["Kept rate", "78%"],
              ["Responses", "2 of 9"],
              ["Spend", "$0.84"],
            ].map(([label, value]) => (
              <div key={label} className={`${card} flex-1 px-3 py-2.5`}>
                <p className="text-xs text-muted">{label}</p>
                <p className="text-lg font-semibold tracking-tight tabular-nums">{value}</p>
              </div>
            ))}
          </div>
          <p className="mt-5 mb-1 text-[13px] font-medium text-muted">Frontend engineer</p>
          {matches.map((match) => (
            <div
              key={match.company}
              className="border-line flex items-center gap-3 border-b py-2.5 last:border-b-0"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{match.title}</p>
                <p className="truncate text-[13px] text-muted">{match.company}</p>
              </div>
              <ProofStrip proof={match.proof} />
            </div>
          ))}
          <p className="mt-5 mb-2.5 text-[13px] font-medium text-muted">Needs you</p>
          <div className={`${card} flex items-center gap-2 px-4 py-3`}>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">Kubernetes?</p>
              <p className="text-[13px] text-muted">6 jobs ask for it</p>
            </div>
            <span className="bg-proof flex h-7.5 items-center rounded-full px-3.5 text-[13px] font-medium text-white">
              Yes
            </span>
            <span className="bg-sunk flex h-7.5 items-center rounded-full px-3.5 text-[13px] font-medium">
              No
            </span>
          </div>
        </div>
      </div>
    </figure>
  )
}

/** A review card on its own, with one requirement of each kind. */
export function ReviewPreview() {
  const rows: typeof requirements = [
    ...requirements.slice(0, 2),
    { status: "open", text: "Kubernetes", proof: "No fact mentions Kubernetes." },
    {
      status: "missing",
      text: "Based in the United States",
      proof: "A fact says you live in Canada.",
    },
  ]
  const proof = rows.map((one) => one.status)
  return (
    <figure
      role="img"
      aria-label="A job review. Two requirements are proven, each with the fact and document that prove it. One is open because no fact mentions it, and one is missing because a fact rules it out."
      className={`${card} px-4 pt-3.5 pb-1.5 text-left leading-normal`}
    >
      <div aria-hidden="true">
        <div className="flex items-center gap-3 pb-1">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">Platform Engineer</p>
            <p className="truncate text-[13px] text-muted">Cobalt Harbor · Remote (US)</p>
          </div>
          <ProofStrip proof={proof} large />
          <Count proof={proof} />
        </div>
        <p className="py-2 text-sm">Two of four requirements are proven by your Ledgerly work.</p>
        <Evidence rows={rows} />
      </div>
    </figure>
  )
}

/** A written resume after the claim check: the lines that were proven, and the one that was taken out. */
export function DocumentPreview() {
  return (
    <figure
      role="img"
      aria-label="A resume written for one job. Seven lines are marked proven. One line, about Kubernetes, was removed because no cited fact mentions it."
      className={`${card} px-4 py-3.5 text-left leading-normal`}
    >
      <div aria-hidden="true">
        <div className="flex items-center gap-2.5">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">Resume</p>
            <p className="truncate text-[13px] text-muted">
              Senior Frontend Engineer · Quillstack
            </p>
          </div>
          <span className="bg-sunk flex h-7 items-center rounded-full px-3 text-xs font-medium">
            PDF
          </span>
          <span className="bg-proof-wash text-proof-ink rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap">
            7 lines proven
          </span>
        </div>
        <div className="border-line mt-3 flex flex-col gap-3.5 border-t pt-3.5 text-sm">
          <div>
            <p className="mb-1 text-xs font-medium text-muted">Summary</p>
            <p>Frontend engineer who led a design system used by six product teams.</p>
          </div>
          <div>
            <p className="mb-1 text-xs font-medium text-muted">Experience</p>
            <p>Senior Frontend Engineer, Ledgerly, 2021 to 2024</p>
            <p>Led the React and TypeScript design system across six product teams.</p>
            <p>Cut the main bundle size by 38% by splitting routes.</p>
            <p>Mentored three mid-level engineers, two of whom were promoted.</p>
          </div>
        </div>
        <div className="bg-open-wash text-open-ink mt-3.5 rounded-xl px-3 py-2.5 text-[13px]">
          <p className="font-medium">1 line removed</p>
          <p className="mt-1">
            Ran Kubernetes clusters in production.{" "}
            <span className="opacity-80">No cited fact mentions Kubernetes.</span>
          </p>
        </div>
      </div>
    </figure>
  )
}
