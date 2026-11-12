import Link from "next/link"
import { after, connection } from "next/server"
import { ArrowRightIcon } from "lucide-react"

import { ChunkChip } from "@/components/chunk-chip"
import { DetailList } from "@/components/detail-list"
import { FitGauge } from "@/components/fit-gauge"
import { QuickSearch } from "@/components/quick-search"
import { SetupCheck } from "@/components/setup-check"
import { SourceCredit } from "@/components/source-credit"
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
import { formatDate } from "@/lib/format"
import { planFor, planPreview } from "@/lib/jobs/search-plan"
import { store } from "@/lib/store"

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
      <div className="flex flex-col gap-6 py-6 lg:py-12">
        <h1 className="font-display text-[length:calc(var(--display-scale)*3rem)] text-balance sm:text-[length:calc(var(--display-scale)*4rem)]">
          <span className="display-mark">Start with your resume.</span>
        </h1>
        <div>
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
  const cited = best?.judgement.requirements
    .filter((r) => r.status === "met")
    .slice(0, 3)
  const chunks = new Map(
    kb.chunks
      .filter((c) => cited?.some((r) => r.evidence.includes(c.id)))
      .map((c) => [c.id, c])
  )
  const threshold = latest?.criteria.minScore ?? 70
  const plan = await planPreview(kb)
  if (plan.stale) after(() => planFor(kb))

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
        <QuickSearch titles={plan.titles} />
      </div>

      <div
        className={best ? "grid gap-6 lg:grid-cols-[1.5fr_1fr]" : "grid gap-6"}
      >
        {best && (
          <div className="flex min-w-0 flex-col gap-6">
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
                    <SourceCredit job={best.job} />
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
                  {cited!.map((r) => (
                    <li
                      key={r.requirement}
                      className="flex flex-col gap-1.5 text-sm"
                    >
                      <span>{r.requirement}</span>
                      {r.evidence.length > 0 && (
                        <span className="flex flex-wrap gap-1">
                          {r.evidence.map((id) => (
                            <ChunkChip key={id} id={id} chunks={chunks} />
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
                      <SourceCredit job={job} />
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
        )}

        <div
          className={`flex min-w-0 flex-col gap-6 self-start ${best ? "" : "max-w-md"}`}
        >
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
        </div>
      </div>
    </>
  )
}
