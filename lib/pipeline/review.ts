import "server-only"

import type {
  JobPosting,
  KnowledgeBase,
  PipelineEvent,
  Run,
} from "@/lib/domain"
import { reviewSlots } from "@/lib/funnel"
import { storedJudgements, storeJudgement } from "@/lib/judgements"
import { judge } from "@/lib/match"
import { errorMessage } from "@/lib/pipeline/errors"
import { requirementsFor } from "@/lib/requirements"
import { store } from "@/lib/store"
import { fallible } from "@/lib/tasks"

const JUDGE_CONCURRENCY = 4

export type Candidates = Map<string, { job: JobPosting; vector: number[] }>

/** Postings extracted in one call, so a call stays as small as the review counts it was timed at. */
const REQUIREMENTS_PER_CALL = 10

export /**
 * Serves every listed posting already reviewed against the same facts, then reviews the top `slots` of the rest,
 * so a stored review frees its slot for the next posting down the list.
 */
async function* reviewShortlist(
  kb: KnowledgeBase,
  run: Run,
  byId: Candidates,
  slots: number
): AsyncGenerator<PipelineEvent> {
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
