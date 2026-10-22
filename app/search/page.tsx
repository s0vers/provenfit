import type { Metadata } from "next"
import Link from "next/link"
import { connection } from "next/server"
import { UserRoundIcon } from "lucide-react"

import { PageHeader } from "@/components/page-header"
import { SearchWorkspace } from "@/components/search/search-workspace"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { aiSetup } from "@/lib/ai"
import { dailySearchView } from "@/lib/daily-search"
import { store } from "@/lib/store"
import { toView } from "@/lib/views"

export const metadata: Metadata = { title: "Find jobs" }

export default async function SearchPage({
  searchParams,
}: {
  searchParams: Promise<{ run?: string; q?: string }>
}) {
  await connection()
  const { run: runId, q } = await searchParams
  const [kb, runs, remembered, daily, lastScheduled] = await Promise.all([
    store.knowledgeBase(),
    store.runs(),
    store.rememberedCount(),
    store.dailySearch(),
    store.lastScheduledRun(),
  ])
  const run = runId ? await store.run(runId) : null
  const ai = aiSetup()

  return (
    <>
      <PageHeader
        title="Find jobs"
        description="Five live job boards, ranked against your facts and reviewed requirement by requirement."
      />
      {kb ? (
        <SearchWorkspace
          key={run?.id ?? `new-${q ?? ""}`}
          kb={toView(kb)}
          initialRun={run}
          autoQuery={
            !run && q && q.trim().length >= 2
              ? q.trim().slice(0, 80)
              : undefined
          }
          remembered={remembered}
          webSearch={ai.ok && ai.webSearch}
          daily={dailySearchView(daily, lastScheduled)}
          recentRuns={runs.slice(0, 6).map((r) => ({
            id: r.id,
            query: r.criteria.query,
            scheduled: r.trigger === "scheduled",
            createdAt: r.createdAt,
            judged: Object.keys(r.judged).length,
            written: Object.keys(r.applications).length,
          }))}
        />
      ) : (
        <Empty className="min-h-[50svh] border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <UserRoundIcon />
            </EmptyMedia>
            <EmptyTitle>Add your resume first</EmptyTitle>
            <EmptyDescription>
              Matching is grounded in your experience, so it needs your resume
              before it can search.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button
              variant="signal"
              size="lg"
              nativeButton={false}
              render={<Link href="/profile" />}
            >
              Upload your resume
            </Button>
          </EmptyContent>
        </Empty>
      )}
    </>
  )
}
