import { z } from "zod"

import { assertWithinBudget, BudgetReached } from "@/lib/ai/budget"
import { bestUnreviewed, rankJobs } from "@/lib/jobs/matches"
import { listSearches } from "@/lib/jobs/searches"

import { defineSkill } from "./define"
import { findJobs } from "./find-jobs"
import type { dailySearchResult } from "./results"
import { reviewJob } from "./review-job"

const reviewsPerSearch = 3

export const dailySearch = defineSkill({
  name: "daily_search",
  description:
    "Run every saved search now and review the best few postings of each, when the user asks to run their searches.",
  input: z.object({}),
  run: async (_, context): Promise<z.infer<typeof dailySearchResult>> => {
    await rankJobs()
    const searches = []
    let stopped: string | null = null
    const wanted = (await listSearches()).filter(
      (one) => one.criteria.sources.length && (one.daily || !context.unattended),
    )
    for (const search of wanted) {
      const found = await findJobs.run({ search: search.name }, context)
      const reviewed = []
      for (const job_id of stopped ? [] : await bestUnreviewed(search.id, reviewsPerSearch)) {
        try {
          if (context.unattended) await assertWithinBudget()
          const review = await reviewJob.run(
            { jobId: job_id, again: false },
            { ...context, budgetChecked: true },
          )
          reviewed.push({
            jobId: review.jobId,
            title: review.title,
            company: review.company,
            proof: review.requirements.map((one) => one.status),
          })
        } catch (error) {
          if (!(error instanceof BudgetReached)) throw error
          stopped = error.message
          break
        }
      }
      searches.push({ name: search.name, found: found.found, fresh: found.fresh, reviewed })
    }
    return { kind: "daily_search", searches, stopped }
  },
})
