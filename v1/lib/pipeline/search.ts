import "server-only"

import type {
  PipelineEvent,
  RankedJob,
  Run,
  SearchCriteria,
} from "@/lib/domain"
import { homeFrom } from "@/lib/eligibility"
import { FUNNEL, funnelCaps } from "@/lib/funnel"
import { checkPostings } from "@/lib/jobs/liveness"
import { planFor, searchTitles } from "@/lib/jobs/search-plan"
import { describeSourceError, jobSources } from "@/lib/jobs/sources"
import { currentKnowledgeBase } from "@/lib/knowledge"
import { embedPostings } from "@/lib/pipeline/embed"
import { errorMessage } from "@/lib/pipeline/errors"
import { prepareJobs } from "@/lib/pipeline/prepare"
import { reviewShortlist } from "@/lib/pipeline/review"
import { rankJobs } from "@/lib/rag/retrieve"
import { rerank } from "@/lib/rerank"
import { newId, store } from "@/lib/store"
import { currentTask, startTask } from "@/lib/tasks"

/** A search ranks and reviews postings but never writes applications; the user asks for each one. */
export async function* runSearch(
  criteria: SearchCriteria,
  trigger: NonNullable<Run["trigger"]> = "manual"
): AsyncGenerator<PipelineEvent> {
  const kb = await currentKnowledgeBase()
  if (!kb) {
    yield {
      type: "error",
      message: "Upload your resume on the User information page first.",
    }
    return
  }

  const run: Run = {
    id: newId(),
    criteria,
    createdAt: new Date().toISOString(),
    status: "running",
    trigger,
    sources: [],
    jobs: [],
    ranked: [],
    judged: {},
    applications: {},
  }
  await store.saveRun(run)
  yield { type: "run", runId: run.id, criteria }

  try {
    yield {
      type: "stage",
      stage: "fetch",
      status: "running",
      detail: "Planning the titles to search for",
    }
    const titles = searchTitles(criteria, await planFor(kb, run.id))
    if (!titles.length)
      throw new Error(
        "Add the roles you want on the User information page, or type one to search for."
      )
    run.titles = titles
    yield {
      type: "stage",
      stage: "fetch",
      status: "running",
      detail: `Querying ${criteria.sources.length} job sources for ${titles.slice(0, 3).join(", ")}${titles.length > 3 ? ` and ${titles.length - 3} more titles` : ""}`,
    }
    const home = homeFrom(kb.profile, kb.preferences)
    const settled = await Promise.allSettled(
      criteria.sources.map((s) =>
        jobSources[s].fetch({ criteria, titles, home, runId: run.id })
      )
    )
    run.sources = settled.map((r, i) => {
      const source = criteria.sources[i]
      return r.status === "fulfilled"
        ? { source, count: r.value.length }
        : { source, count: 0, error: describeSourceError(source, r.reason) }
    })
    const { jobs, ineligible, nonJobs, where } = prepareJobs(
      settled.flatMap((r) => (r.status === "fulfilled" ? r.value : [])),
      criteria,
      titles,
      home
    )
    run.hiddenIneligible = ineligible
    const homeName = home
      ? home.country.replace(/\b\w/g, (c) => c.toUpperCase())
      : ""
    yield { type: "sources", results: run.sources }
    if (ineligible)
      yield { type: "eligibility", hidden: ineligible, home: homeName }
    yield {
      type: "stage",
      stage: "fetch",
      status: "done",
      detail: `${jobs.length} postings open to you${ineligible ? `, ${ineligible} that cannot hire in ${homeName} left out` : ""}${nonJobs ? `, ${nonJobs} that are not jobs left out` : ""}`,
    }

    if (!jobs.length) {
      for (const stage of ["embed", "rank", "rerank", "judge"] as const) {
        yield {
          type: "stage",
          stage,
          status: "skipped",
          detail: "No postings to process",
        }
      }
      run.status = "done"
      await store.saveRun(run)
      yield { type: "done", runId: run.id }
      return
    }

    yield {
      type: "stage",
      stage: "embed",
      status: "running",
      detail: `Embedding ${jobs.length} postings`,
    }
    const { postings, cachedCount } = await embedPostings(jobs)
    yield {
      type: "stage",
      stage: "embed",
      status: "done",
      detail: `${jobs.length - cachedCount} embedded, ${cachedCount} from the embedding cache`,
    }

    yield {
      type: "stage",
      stage: "rank",
      status: "running",
      detail: "Checking memory, then fusing dense and BM25 rankings",
    }
    // A posting you marked stays hidden even when seen jobs are shown; that switch is for what you only saw.
    const decided = await store.decidedBefore(postings)
    const seen = criteria.includeSeen
      ? new Set<number>()
      : (await store.seenBefore(postings)).difference(decided)
    const candidates = postings.filter(
      (_, i) => !seen.has(i) && !decided.has(i)
    )
    run.hiddenSeen = seen.size
    run.hiddenDecided = decided.size
    yield {
      type: "memory",
      hidden: seen.size,
      decided: decided.size,
      remembered: await store.rememberedCount(),
    }

    const byId = new Map(candidates.map((c) => [c.job.id, c]))
    const feedback = await store.verdictFeedback()
    const caps = funnelCaps(candidates.length)
    const ranked = rankJobs(
      kb,
      candidates.map((c) => c.job),
      candidates.map((c) => c.vector),
      feedback
    ).map((r) => ({ ...r, eligibility: where.get(r.jobId)?.reason }))
    // Boards keep listing some closed jobs, and web search reads a lagging index, so every link a model reads is
    // checked first. The spares replace the ones that turn out closed.
    const top = ranked.slice(0, caps.rerank + FUNNEL.closedSpares)
    yield {
      type: "stage",
      stage: "rank",
      status: "running",
      detail: `Checking ${top.length} postings are still open`,
    }
    const liveness = await checkPostings(
      top.map((r) => byId.get(r.jobId)!.job.url)
    )
    const checkedAt = new Date().toISOString()
    await store.savePostingChecks(
      top.map((r, i) => ({
        jobId: r.jobId,
        check: { ...liveness[i], checkedAt },
      }))
    )
    const closedIds = new Set(
      top.flatMap((r, i) => (liveness[i].status === "closed" ? [r.jobId] : []))
    )
    run.hiddenClosed = closedIds.size
    if (closedIds.size) yield { type: "closed", hidden: closedIds.size }
    const listed = ranked.filter((r) => !closedIds.has(r.jobId))
    const open = listed.slice(0, caps.rerank)
    const show = (list: RankedJob[]) => {
      run.ranked = list
      run.jobs = list.map((r) => byId.get(r.jobId)!.job)
    }
    show(listed)
    await store.saveRun(run)
    yield { type: "ranked", jobs: run.jobs, ranked: run.ranked }
    yield {
      type: "stage",
      stage: "rank",
      status: "done",
      detail: `${listed.length} new ranked${seen.size ? `, ${seen.size} seen before hidden` : ""}${decided.size ? `, ${decided.size} you marked hidden` : ""}${closedIds.size ? `, ${closedIds.size} closed left out` : ""}`,
    }

    if (open.length > caps.review) {
      yield {
        type: "stage",
        stage: "rerank",
        status: "running",
        detail: `Recruiter-style pass over the top ${open.length}`,
      }
      try {
        const knownEligible = new Set(
          open
            .filter((r) => where.get(r.jobId)?.verdict === "eligible")
            .map((r) => r.jobId)
        )
        const reranked = await rerank(
          kb,
          open.map((r) => byId.get(r.jobId)!.job),
          open,
          homeName,
          knownEligible,
          feedback,
          run.id
        )
        show([...reranked.ranked, ...listed.slice(open.length)])
        run.hiddenIneligible = (run.hiddenIneligible ?? 0) + reranked.ineligible
        await store.saveRun(run)
        if (reranked.ineligible)
          yield {
            type: "eligibility",
            hidden: reranked.ineligible,
            home: homeName,
          }
        yield { type: "reranked", jobs: run.jobs, ranked: run.ranked }
        yield {
          type: "stage",
          stage: "rerank",
          status: "done",
          detail: `Reordered the top ${open.length} by fit${reranked.ineligible ? `, ${reranked.ineligible} that only hire elsewhere left out` : ""}`,
        }
      } catch (error) {
        yield {
          type: "stage",
          stage: "rerank",
          status: "skipped",
          detail: `Kept retrieval order: ${errorMessage(error)}`,
        }
      }
    } else {
      yield {
        type: "stage",
        stage: "rerank",
        status: "skipped",
        detail: "Shortlist already small enough",
      }
    }

    yield* reviewShortlist(kb, run, byId, caps.review)

    run.status = "done"
    await store.saveRun(run)
    await store.markShown(run, seenJobs(run))
    yield { type: "done", runId: run.id }
  } catch (error) {
    // A cancelled task gives its run its own ending.
    if (currentTask()?.signal.aborted) throw error
    run.status = "failed"
    run.error = errorMessage(error)
    await store.saveRun(run)
    yield { type: "error", message: run.error }
  }
}

/**
 * Starts a search as a task on the subject "search", so it outlives the page that started it. A second start
 * while one runs gets the live task's id. Each event the search yields is stored for the page to follow.
 */
export function startSearch(
  criteria: SearchCriteria,
  trigger: NonNullable<Run["trigger"]> = "manual"
) {
  return startTask(
    "search",
    { subject: "search", input: { criteria, trigger } },
    async (task) => {
      for await (const event of runSearch(criteria, trigger)) {
        if (event.type === "done") return { runId: event.runId }
        if (event.type === "error") throw new Error(event.message)
        if (event.type === "stage")
          void task.stage(event.stage, event.status, event.detail)
        else {
          const { type, ...payload } = event
          void task.emit(type, payload)
        }
      }
      throw new Error("The search ended without a result.")
    }
  )
}

/**
 * The postings a run reviewed or wrote for, which later searches hide as seen. Every eligible posting is listed,
 * so a place in the list says nothing about whether you read it; one you open counts as seen then.
 */
export const seenJobs = (run: Run) =>
  run.jobs.filter((job) => run.judged[job.id] || run.applications[job.id])
