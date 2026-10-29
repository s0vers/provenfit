import "server-only"

import { createHash } from "node:crypto"

import { scoreResume } from "@/lib/ats"
import {
  someWarnings,
  type Application,
  type JobPosting,
  type KnowledgeBase,
  type PasteEvent,
  type PipelineEvent,
  type RankedJob,
  type Run,
  type SearchCriteria,
  type Warnings,
} from "@/lib/domain"
import type { WriteFailed } from "@/lib/run-state"
import { embed } from "@/lib/embeddings"
import {
  eligibility,
  homeFrom,
  locationTerms,
  matchesLocation,
  type Eligibility,
  type Home,
} from "@/lib/eligibility"
import { FUNNEL, funnelCaps, reviewSlots } from "@/lib/funnel"
import { checkPostings } from "@/lib/jobs/liveness"
import { readPastedJob, type PastedJob } from "@/lib/jobs/pasted"
import { planFor, searchTitles } from "@/lib/jobs/search-plan"
import { describeSourceError, jobSources } from "@/lib/jobs/sources"
import { storedJudgements, storeJudgement } from "@/lib/judgements"
import { judge, writeApplication } from "@/lib/match"
import { currentKnowledgeBase } from "@/lib/knowledge"
import { bm25 } from "@/lib/rag/lexical"
import { jobText, rankJobs } from "@/lib/rag/retrieve"
import { rerank } from "@/lib/rerank"
import { requirementsFor } from "@/lib/requirements"
import { currentTask, fallible, startTask } from "@/lib/tasks"
import { memoryKey, newId, StaleApplication, store } from "@/lib/store"

/** Everything a run streams: the shared pipeline events plus the write failure only the run page acts on. */
export type RunEvent = PipelineEvent | WriteFailed
const JUDGE_CONCURRENCY = 4

/**
 * Drops reposts and postings the hard filters rule out, including any that cannot hire where the candidate
 * lives, then keeps the postings that share the most terms with the titles searched for, up to the funnel's
 * ceiling. Eligibility runs before that cut, so postings the candidate could never take cannot crowd out the
 * ones they can. Dedupe keys on title, company, and location.
 */
function prepareJobs(
  jobs: JobPosting[],
  criteria: SearchCriteria,
  titles: string[],
  home: Home | null
) {
  const seen = new Set<string>()
  const terms = locationTerms(criteria.location)
  const where = new Map<string, Eligibility>()
  let ineligible = 0
  // Web search often finds a board's own posting; the board's copy has the full description, so it goes first.
  const boardsFirst = [...jobs].sort(
    (a, b) => Number(a.source === "web") - Number(b.source === "web")
  )
  const kept = boardsFirst.filter((job) => {
    const keys = [
      memoryKey(job),
      job.url
        .replace(/^https?:\/\/(www\.)?/, "")
        .replace(/[/?#]+$/, "")
        .toLowerCase(),
    ]
    if (keys.some((key) => seen.has(key))) return false
    for (const key of keys) seen.add(key)
    if (criteria.remoteOnly && !job.remote) return false
    if (!matchesLocation(job, terms)) return false
    if (job.description.length <= 80) return false
    if (!criteria.onlyEligible || !home) return true
    const verdict = eligibility(job, home)
    if (verdict.verdict === "ineligible") {
      ineligible++
      return false
    }
    where.set(job.id, {
      verdict: verdict.verdict,
      reason:
        verdict.verdict === "eligible"
          ? verdict.reason
          : "Unclear where it hires",
    })
    return true
  })
  const relevance = bm25(
    kept.map(
      (j) =>
        `${j.title} ${j.title} ${j.tags.join(" ")} ${j.description.slice(0, 1500)}`
    )
  )(titles)
  // Postings known to hire where the candidate lives go first, so vague "Remote" listings cannot fill the cut.
  const certain = (job: JobPosting) =>
    where.get(job.id)?.verdict === "eligible" ? 0 : 1
  const top = kept
    .map((job, i) => ({ job, relevance: relevance[i] }))
    .sort(
      (a, b) =>
        certain(a.job) - certain(b.job) ||
        b.relevance - a.relevance ||
        b.job.postedAt.localeCompare(a.job.postedAt)
    )
    .slice(0, FUNNEL.ranked)
    .map(({ job }) => job)
  return { jobs: top, ineligible, where }
}

const contentHash = (job: JobPosting) =>
  createHash("sha256").update(jobText(job)).digest("hex").slice(0, 32)

/** Embeds only postings whose text has not been embedded before; the rest come from Postgres. */
async function embedPostings(jobs: JobPosting[]) {
  const hashes = jobs.map(contentHash)
  const cached = await store.cachedEmbeddings(hashes)
  const missing = jobs
    .map((job, i) => ({ job, i }))
    .filter(({ i }) => !cached.has(hashes[i]))
  const fresh = missing.length
    ? await embed(
        missing.map(({ job }) => jobText(job)),
        "RETRIEVAL_QUERY"
      )
    : []
  const vectors = hashes.map((h) => cached.get(h))
  missing.forEach(({ i }, k) => (vectors[i] = fresh[k]))
  const postings = jobs.map((job, i) => ({
    job,
    hash: hashes[i],
    vector: vectors[i]!,
  }))
  await store.savePostings(postings)
  return { postings, cachedCount: jobs.length - missing.length }
}

export async function* runSearch(
  criteria: SearchCriteria,
  trigger: NonNullable<Run["trigger"]> = "manual"
): AsyncGenerator<RunEvent> {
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
    const { jobs, ineligible, where } = prepareJobs(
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
      detail: `${jobs.length} postings open to you${ineligible ? `, ${ineligible} that cannot hire in ${homeName} left out` : ""}`,
    }

    if (!jobs.length) {
      for (const stage of [
        "embed",
        "rank",
        "rerank",
        "judge",
        "generate",
      ] as const) {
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

    // Marked only now, once the rerank has set which postings sit at the top of the list.
    await store.markShown(run, shownJobs(run))
    yield* reviewShortlist(kb, run, byId, caps.review)
    yield* writeApplications(kb, run, byId)

    run.status = "done"
    await store.saveRun(run)
    await store.markShown(run, shownJobs(run))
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

/** One paste per posting: a double click, or the same link sent again while it runs, follows the live task. */
const pasteSubject = (input: PastedJob) =>
  `paste:${createHash("sha256")
    .update(
      input.kind === "link"
        ? input.url
        : input.kind === "text"
          ? input.text
          : input.bytes
    )
    .digest("hex")
    .slice(0, 32)}`

/** The file's bytes live only in this closure; the task row keeps what identifies the paste. */
export function startPaste(input: PastedJob) {
  return startTask(
    "paste",
    {
      subject: pasteSubject(input),
      input:
        input.kind === "link"
          ? { kind: "link", url: input.url }
          : input.kind === "file"
            ? { kind: "file", name: input.name }
            : { kind: "text" },
    },
    async (task) => {
      for await (const event of tailorPastedJob(input)) {
        if (event.type === "done") return { applicationId: event.applicationId }
        void task.stage(event.stage, "running", event.detail)
      }
      throw new Error("The paste ended without an application.")
    }
  )
}

/** A job the candidate found elsewhere gets the same review and grounded documents a search match gets. */
async function* tailorPastedJob(input: PastedJob): AsyncGenerator<PasteEvent> {
  const kb = await currentKnowledgeBase()
  if (!kb)
    throw new Error("Upload your resume on the User information page first.")
  const traceId = newId()
  yield { type: "stage", stage: "read", detail: "Reading the posting" }
  const job = await readPastedJob(input, traceId)
  const [{ vector }] = (await embedPostings([job])).postings
  yield {
    type: "stage",
    stage: "review",
    detail: `Pulling out what ${job.company || "the employer"} requires`,
  }
  await fallible("review", "requirements-missing", () =>
    requirementsFor([job], traceId)
  )
  yield {
    type: "stage",
    stage: "write",
    detail: "Reviewing fit and writing the letter and resume",
  }
  // A failed review must not cost the documents; a score of 0 is one the UI already hides.
  const warnings: Warnings = {}
  const score = fallible(
    "review",
    "score-missing",
    async () => (await judge(kb, job, vector, traceId)).score,
    warnings
  ).then((score) => score ?? 0)
  yield {
    type: "done",
    applicationId: await createApplication(
      traceId,
      job,
      vector,
      score,
      kb,
      warnings
    ),
  }
}

type Candidates = Map<string, { job: JobPosting; vector: number[] }>

/** The top of the list, and every posting reviewed or written for, which later searches hide as seen. */
const shownJobs = (run: Run) =>
  run.jobs.filter(
    (job, i) =>
      i < FUNNEL.shown || run.judged[job.id] || run.applications[job.id]
  )

/** Postings extracted in one call, so a call stays as small as the review counts it was timed at. */
const REQUIREMENTS_PER_CALL = 10

/**
 * Serves every listed posting already reviewed against the same facts, then reviews the top `slots` of the rest,
 * so a stored review frees its slot for the next posting down the list.
 */
async function* reviewShortlist(
  kb: KnowledgeBase,
  run: Run,
  byId: Candidates,
  slots: number
): AsyncGenerator<RunEvent> {
  const stored = await storedJudgements(kb, run.jobs)
  for (const [jobId, judgement] of stored) {
    run.judged[jobId] = judgement
    yield { type: "judged", jobId, judgement }
  }
  const shortlist = reviewSlots(
    run.ranked.map((r) => r.jobId),
    new Set(stored.keys()),
    slots
  ).map((jobId) => byId.get(jobId)!)
  yield {
    type: "stage",
    stage: "judge",
    status: "running",
    detail: `Extracting requirements for ${shortlist.length} postings`,
  }
  await fallible("judge", "requirements-missing", () =>
    Promise.all(
      Array.from(
        { length: Math.ceil(shortlist.length / REQUIREMENTS_PER_CALL) },
        (_, i) =>
          requirementsFor(
            shortlist
              .slice(i * REQUIREMENTS_PER_CALL, (i + 1) * REQUIREMENTS_PER_CALL)
              .map((c) => c.job),
            run.id
          )
      )
    )
  )
  yield {
    type: "stage",
    stage: "judge",
    status: "running",
    detail: `Requirement-level review of ${shortlist.length} postings${stored.size ? `, ${stored.size} reviewed before` : ""}`,
  }

  let failures = 0
  // The first review runs alone so it writes the knowledge-base cache; calls started together cannot read
  // an entry none of them has finished writing.
  for (let i = 0; i < shortlist.length; i += i === 0 ? 1 : JUDGE_CONCURRENCY) {
    const batch = shortlist.slice(i, i === 0 ? 1 : i + JUDGE_CONCURRENCY)
    for (const { job } of batch) yield { type: "judging", jobId: job.id }
    const results = await Promise.allSettled(
      batch.map(async ({ job, vector }) => {
        const judgement = await judge(kb, job, vector, run.id)
        await storeJudgement(kb, job, judgement)
        return judgement
      })
    )
    for (const [k, result] of results.entries()) {
      const jobId = batch[k].job.id
      if (result.status === "fulfilled") {
        run.judged[jobId] = result.value
        yield { type: "judged", jobId, judgement: result.value }
      } else {
        failures++
        yield {
          type: "judge-failed",
          jobId,
          message: errorMessage(result.reason),
        }
      }
    }
    await store.saveRun(run)
  }
  yield {
    type: "stage",
    stage: "judge",
    status: "done",
    detail: `${shortlist.length - failures} reviewed${stored.size ? `, ${stored.size} reviewed before` : ""}${failures ? `, ${failures} failed` : ""}`,
  }
}

async function* writeApplications(
  kb: KnowledgeBase,
  run: Run,
  byId: Candidates
): AsyncGenerator<RunEvent> {
  const { minScore, maxGenerated } = run.criteria
  const matches = Object.entries(run.judged)
    .filter(([, j]) => j.score >= minScore)
    .sort((a, b) => b[1].score - a[1].score)
    .slice(0, maxGenerated)
  if (!matches.length) {
    yield {
      type: "stage",
      stage: "generate",
      status: "skipped",
      detail: maxGenerated
        ? `No posting reached ${minScore}`
        : "Automatic writing is off",
    }
    return
  }
  yield {
    type: "stage",
    stage: "generate",
    status: "running",
    detail: `Writing ${matches.length} tailored ${matches.length === 1 ? "application" : "applications"}`,
  }
  for (const [jobId, judgement] of matches) {
    const { job, vector } = byId.get(jobId)!
    try {
      const applicationId = await createApplication(
        run.id,
        job,
        vector,
        judgement.score,
        kb
      )
      run.applications[jobId] = applicationId
      await store.saveRun(run)
      yield { type: "application", jobId, applicationId }
    } catch (error) {
      yield {
        type: "write-failed",
        jobId,
        message: `Writing failed: ${errorMessage(error)}`,
      }
    }
  }
  const written = Object.keys(run.applications).length
  yield {
    type: "stage",
    stage: "generate",
    status: "done",
    detail: `${written} ${written === 1 ? "application" : "applications"} ready`,
  }
}

/** A pasted job reviews and writes at once, so its score may still be on the way while the letter is written. */
export async function createApplication(
  runId: string,
  job: JobPosting,
  jobVector: number[],
  score: number | Promise<number>,
  kb: KnowledgeBase,
  /** Steps that already failed for this posting, such as its review. */
  warnings: Warnings = {}
) {
  const [{ docs, evidence, model, claimCheck }, fit] = await Promise.all([
    writeApplication(kb, job, jobVector, runId, warnings),
    score,
  ])
  const id = newId()
  const application: Application = {
    id,
    runId,
    job,
    score: fit,
    docs,
    evidence,
    model,
    claimCheck,
    createdAt: new Date().toISOString(),
  }
  // A failed score must not cost the application; the page scores it again when it opens.
  const ats = await fallible(
    "ats",
    "ats-missing",
    () => scoreResume(kb, application),
    warnings
  )
  await store.saveApplication({
    ...application,
    ats,
    warnings: someWarnings(warnings),
  })
  await store.setApplication(job.id, id)
  return id
}

/**
 * Writes an application for a posting a search reviewed, as a task on the posting, so a double click writes one.
 * The run gets the application once it is saved.
 */
export function startWrite(run: Run, job: JobPosting) {
  return startTask(
    "write",
    {
      subject: `posting:${job.id}`,
      input: { runId: run.id, jobId: job.id },
    },
    async () => {
      const kb = await currentKnowledgeBase()
      if (!kb)
        throw new Error(
          "Upload your resume on the User information page first."
        )
      const [vector] = await embed([jobText(job)], "RETRIEVAL_QUERY")
      const applicationId = await createApplication(
        run.id,
        job,
        vector,
        run.judged[job.id]?.score ?? 0,
        kb
      )
      const latest = (await store.run(run.id)) ?? run
      latest.applications[job.id] = applicationId
      await store.saveRun(latest)
      return { applicationId }
    }
  )
}

export function errorMessage(error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  if (
    /RESOURCE_EXHAUSTED|"code":\s*429|\b429 Too Many|Too Many Requests|rate.?limit/i.test(
      message
    )
  ) {
    return "The model provider is rate-limited right now. Try again shortly."
  }
  return message.length > 240 ? `${message.slice(0, 240)}...` : message
}

/** A save from a stale copy is a conflict; anything else failed upstream. */
export const errorResponse = (error: unknown) =>
  Response.json(
    { error: errorMessage(error) },
    { status: error instanceof StaleApplication ? 409 : 502 }
  )
