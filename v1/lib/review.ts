import "server-only"

import type { JobPosting, Run } from "@/lib/domain"
import { embed } from "@/lib/embeddings"
import { storedJudgements, storeJudgement } from "@/lib/judgements"
import { currentKnowledgeBase } from "@/lib/knowledge"
import { judge } from "@/lib/match"
import { jobText } from "@/lib/rag/retrieve"
import { store } from "@/lib/store"
import { startTask } from "@/lib/tasks"

/**
 * Reviews one posting a search listed but did not review, as a task on the posting, so a double click reviews it
 * once. A review stored against the same facts is served without a call. The run gets the review once it is saved.
 */
export function startReview(run: Run, job: JobPosting) {
  return startTask(
    "review",
    { subject: `review:${job.id}`, input: { runId: run.id, jobId: job.id } },
    async () => {
      const kb = await currentKnowledgeBase()
      if (!kb)
        throw new Error(
          "Upload your resume on the User information page first."
        )
      let judgement = (await storedJudgements(kb, [job])).get(job.id)
      if (!judgement) {
        const [vector] = await embed([jobText(job)], "RETRIEVAL_QUERY")
        judgement = await judge(kb, job, vector, run.id)
        await storeJudgement(kb, job, judgement)
      }
      const latest = (await store.run(run.id)) ?? run
      latest.judged[job.id] = judgement
      await store.saveRun(latest)
      // A posting reviewed on request counts as seen, as a search's own reviews do.
      await store.markSeen(job.id)
      return { judgement }
    }
  )
}
