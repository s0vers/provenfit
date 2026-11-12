import "server-only"

import { scoreResume } from "@/lib/ats"
import {
  someWarnings,
  type Application,
  type JobPosting,
  type KnowledgeBase,
  type Run,
  type Warnings,
} from "@/lib/domain"
import { embed } from "@/lib/embeddings"
import { currentKnowledgeBase } from "@/lib/knowledge"
import { withModelSlot, writeApplication } from "@/lib/match"
import { jobText } from "@/lib/rag/retrieve"
import { newId, store } from "@/lib/store"
import { fallible, startTask } from "@/lib/tasks"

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
  const [{ docs, evidence, model, claimCheck, keywordSupport }, fit] =
    await Promise.all([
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
    () => scoreResume(kb, application, keywordSupport),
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
    // The slot comes before the first query, so a write waiting for one holds no database connection.
    () =>
      withModelSlot(async () => {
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
      })
  )
}
