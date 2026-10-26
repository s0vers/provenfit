import Link from "next/link"
import { connection } from "next/server"
import { ArrowRightIcon } from "lucide-react"

import { FitGauge } from "@/components/fit-gauge"
import { QuickSearch } from "@/components/quick-search"
import { SetupCheck } from "@/components/setup-check"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardAction,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item"
import { aiSetup, providerLabels } from "@/lib/ai"
import { query } from "@/lib/db"
import { EMBEDDING_DIMENSIONS, EMBEDDING_MODEL } from "@/lib/embedding-config"
import { formatDate } from "@/lib/format"
import { store } from "@/lib/store"

const steps = [
  {
    title: "Read",
    body: "Your resume goes to your model provider and nowhere else, and becomes a typed profile, split by role, project, and skill group. A model writes a line of context for each piece, and every piece is stored in Postgres with its vector.",
  },
  {
    title: "Rank",
    body: "Postings from five live boards are embedded once and cached, jobs you have already seen are left out, and the rest are ranked by meaning and by exact terms at once.",
  },
  {
    title: "Rerank",
    body: "A fast model reads the shortlist the way a recruiter would and reorders it, so keyword overlap alone never gets a posting reviewed.",
  },
  {
    title: "Review",
    body: "Each posting is broken into its requirements, and each requirement runs its own hybrid search over your facts. The reviewer scores fit from that evidence and cites it.",
  },
  {
    title: "Write",
    body: "Strong matches get a cover letter and a tailored resume. Skills you do not have and roles it never saw are filtered out before the PDF renders.",
  },
]

function DetailList({ rows }: { rows: string[][] }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="min-w-0 truncate font-mono text-xs leading-5">
            {value}
          </dd>
        </div>
      ))}
    </dl>
  )
}

async function SystemCard() {
  const system = await store.system().catch(() => null)
  const ai = aiSetup()
  const rows = [
    ["Model provider", ai.ok ? providerLabels[ai.provider] : "Not set up"],
    ...(ai.ok
      ? [
          ["Reviews and chat", ai.models.smart],
          ["Fact extraction", ai.models.mid],
          ["Bulk steps and writing", ai.models.fast],
          ["Web search", ai.webSearch ? "Available" : "Not available"],
        ]
      : []),
    [
      "Embeddings",
      `${EMBEDDING_MODEL}, ${EMBEDDING_DIMENSIONS}-d, on this machine`,
    ],
    [
      "Vector store",
      system
        ? `Postgres ${system.postgres} + pgvector ${system.pgvector}, HNSW`
        : "Postgres unreachable",
    ],
    [
      "Indexed vectors",
      system ? system.vectors.toLocaleString("en-US") : "unknown",
    ],
  ]
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>System</CardTitle>
      </CardHeader>
      <CardContent>
        <DetailList rows={rows} />
      </CardContent>
    </Card>
  )
}

function HowItWorks() {
  return (
    <ol className="relative flex flex-col gap-5 pl-6 before:absolute before:top-2 before:bottom-2 before:left-[5px] before:w-px before:bg-border">
      {steps.map((step, i) => (
        <li key={step.title} className="relative flex flex-col gap-1">
          <span className="absolute top-1.5 -left-6 size-[11px] rounded-full border-2 border-background bg-signal-ink" />
          <span className="text-sm font-medium">
            <span className="mr-2 font-mono text-xs text-muted-foreground">
              0{i + 1}
            </span>
            {step.title}
          </span>
          <span className="text-sm text-pretty text-muted-foreground">
            {step.body}
          </span>
        </li>
      ))}
    </ol>
  )
}

/** What stops Provenfit from working at all, checked before anything reads the database. */
async function setupSteps() {
  const ai = aiSetup()
  const database = await query("select 1").then(
    () => null,
    (error: Error) => error.message
  )
  return [
    ai.ok
      ? {
          title: "AI provider",
          ok: true,
          detail: `${providerLabels[ai.provider]}, ${ai.models.smart} for reviews.`,
        }
      : {
          title: "AI provider",
          ok: false,
          detail: ai.problem,
          fix: "cp .env.example .env\n# then add one key, for example ANTHROPIC_API_KEY=...",
        },
    database
      ? {
          title: "Database",
          ok: false,
          detail: database,
          fix: "docker compose up -d",
        }
      : {
          title: "Database",
          ok: true,
          detail: "Postgres with pgvector is reachable.",
        },
  ]
}

export default async function OverviewPage() {
  await connection()
  const setup = await setupSteps()
  if (setup.some((step) => !step.ok)) return <SetupCheck steps={setup} />
  const [kb, runs, applications, remembered] = await Promise.all([
    store.knowledgeBase(),
    store.runs(),
    store.applications(),
    store.rememberedCount(),
  ])

  if (!kb) {
    return (
      <div className="grid gap-12 py-6 lg:grid-cols-[1.2fr_1fr] lg:py-12">
        <div className="flex flex-col gap-6">
          <h1 className="font-display text-[length:calc(var(--display-scale)*3rem)] text-balance sm:text-[length:calc(var(--display-scale)*4rem)]">
            <span className="display-mark">Start with your resume.</span>
          </h1>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="signal"
              size="xl"
              nativeButton={false}
              render={<Link href="/profile" />}
            >
              Upload resume
              <ArrowRightIcon data-icon="inline-end" />
            </Button>
          </div>
        </div>
        <Card>
          <CardHeader>
            <CardTitle>How Provenfit works</CardTitle>
          </CardHeader>
          <CardContent>
            <HowItWorks />
          </CardContent>
        </Card>
      </div>
    )
  }

  const latest = runs.find((r) => Object.keys(r.judged).length)
  const postings = latest
    ? await store.postingChecks(Object.keys(latest.judged))
    : new Map()
  const matches = latest
    ? Object.entries(latest.judged)
        .sort((a, b) => b[1].score - a[1].score)
        .flatMap(([jobId, judgement]) => {
          const job = latest.jobs.find((j) => j.id === jobId)
          return job && postings.get(job.id)?.status !== "closed"
            ? [{ job, judgement }]
            : []
        })
    : []
  const [best, ...rest] = matches
  const threshold = latest?.criteria.minScore ?? 70
  const skillCount = kb.profile.skills.reduce((n, g) => n + g.items.length, 0)
  const facts = [
    `${kb.chunks.length} facts`,
    `${kb.profile.experience.length} roles`,
    `${skillCount} skills`,
    `${runs.length} ${runs.length === 1 ? "search" : "searches"}`,
    `${remembered} jobs seen`,
    `${applications.length} ${applications.length === 1 ? "application" : "applications"}`,
  ]

  return (
    <>
      <div className="flex flex-col gap-5">
        <div className="flex flex-col gap-2">
          <h1 className="font-display text-[length:calc(var(--display-scale)*2.5rem)] text-balance sm:text-[length:calc(var(--display-scale)*3.25rem)]">
            <span className="display-mark">
              {kb.profile.name.split(" ")[0]}, here is where you fit.
            </span>
          </h1>
          <p className="text-sm text-muted-foreground">
            {facts.map((fact, i) => (
              <span key={fact}>
                {i > 0 && <span className="mx-2 text-border">/</span>}
                {fact}
              </span>
            ))}
          </p>
        </div>
        <QuickSearch
          defaultQuery={
            latest?.criteria.query ??
            kb.preferences.desiredRoles[0] ??
            kb.profile.headline.split(/[,|(]/)[0].trim()
          }
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <div className="flex min-w-0 flex-col gap-6">
          {best ? (
            <Card>
              <CardHeader>
                <div className="flex items-start justify-between gap-6">
                  <div className="flex min-w-0 flex-col gap-1">
                    <CardTitle className="text-2xl leading-tight font-semibold tracking-tight">
                      {best.job.title}
                    </CardTitle>
                    <span className="text-sm text-muted-foreground">
                      {best.job.company} · {best.job.location}
                    </span>
                  </div>
                  <FitGauge
                    judgement={best.judgement}
                    threshold={threshold}
                    size="lg"
                  />
                </div>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                <p className="text-sm text-pretty">{best.judgement.summary}</p>
                <ul className="flex flex-col gap-2">
                  {best.judgement.requirements
                    .filter((r) => r.status === "met")
                    .slice(0, 3)
                    .map((r) => (
                      <li
                        key={r.requirement}
                        className="flex flex-col gap-0.5 text-sm"
                      >
                        <span>{r.requirement}</span>
                        {r.evidence.length > 0 && (
                          <span className="flex flex-wrap gap-x-3 font-mono text-xs text-muted-foreground">
                            {r.evidence.map((id) => (
                              <span key={id} className="min-w-0 break-all">
                                {id}
                              </span>
                            ))}
                          </span>
                        )}
                      </li>
                    ))}
                </ul>
              </CardContent>
              <CardFooter className="gap-2 border-t">
                <Button
                  variant="outline"
                  nativeButton={false}
                  render={<Link href={`/search?run=${latest!.id}`} />}
                >
                  {latest!.criteria.query ? (
                    <>All matches for &ldquo;{latest!.criteria.query}&rdquo;</>
                  ) : (
                    "All matches"
                  )}
                </Button>
                {latest!.applications[best.job.id] && (
                  <Button
                    nativeButton={false}
                    render={
                      <Link
                        href={`/applications/${latest!.applications[best.job.id]}`}
                      />
                    }
                  >
                    Open application
                  </Button>
                )}
              </CardFooter>
            </Card>
          ) : (
            <Card>
              <CardHeader>
                <CardTitle>No matches yet</CardTitle>
              </CardHeader>
              <CardFooter>
                <Button nativeButton={false} render={<Link href="/search" />}>
                  Run a search
                </Button>
              </CardFooter>
            </Card>
          )}

          {rest.length > 0 && (
            <ItemGroup className="gap-2">
              {rest.slice(0, 5).map(({ job, judgement }, i) => (
                <Item
                  key={job.id}
                  variant="outline"
                  className="rise bg-card"
                  style={{ "--i": i } as React.CSSProperties}
                >
                  <ItemContent className="min-w-0">
                    <ItemTitle className="w-full truncate">
                      {job.title}
                    </ItemTitle>
                    <ItemDescription className="truncate">
                      {job.company} · {job.location}
                    </ItemDescription>
                  </ItemContent>
                  <ItemActions>
                    {latest!.applications[job.id] && (
                      <Badge variant="secondary">Written</Badge>
                    )}
                    <FitGauge judgement={judgement} threshold={threshold} />
                  </ItemActions>
                </Item>
              ))}
            </ItemGroup>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-6 self-start">
          <Card size="sm">
            <CardHeader>
              <CardTitle>Profile</CardTitle>
              <CardAction>
                <Button
                  variant="ghost"
                  size="sm"
                  nativeButton={false}
                  render={<Link href="/profile" />}
                >
                  Open
                  <ArrowRightIcon data-icon="inline-end" />
                </Button>
              </CardAction>
            </CardHeader>
            <CardContent>
              <DetailList
                rows={[
                  ["Resume", kb.resumeFileName || "Unknown"],
                  ["Updated", formatDate(kb.builtAt)],
                ]}
              />
            </CardContent>
          </Card>
          <SystemCard />
        </div>
      </div>
    </>
  )
}
