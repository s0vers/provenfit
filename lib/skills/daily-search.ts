import { z } from "zod"

import { assertWithinBudget, BudgetReached } from "@/lib/ai/budget"
import { query } from "@/lib/db/client"
import { listSearches } from "@/lib/jobs/searches"

import { defineSkill } from "./define"
import { findJobs } from "./find-jobs"
import type { dailySearchResult } from "./results"
import { reviewJob } from "./review-job"

// The best few new postings of each search are worth a review without being asked; the rest wait for the user.
const reviewsPerSearch = 3

/** A search's best postings that have no review yet and that the user has not turned down. */
const unreviewed = (searchId: string) =>
  query<{ job_id: string }>(
    `select m.job_id from matches m join jobs j on j.id = m.job_id
     where m.search_id = $1 and m.review is null and j.closed_at is null
       and not exists (select 1 from feedback f
                       where f.subject_kind = 'match' and f.subject_id = m.id and f.verdict = 'unfit')
     order by m.rank desc, j.first_seen_at desc, j.id limit $2`,
    [searchId, reviewsPerSearch],
  )

export const dailySearch = defineSkill({
  name: "daily_search",
  description:
    "Run every saved search now: ask the boards, store what is new, rank it, and review the best few postings of each search. The worker runs this once a day; use it when the user asks to run their searches now.",
  input: z.object({}),
  run: async (_, context): Promise<z.infer<typeof dailySearchResult>> => {
    const searches = []
    let stopped: string | null = null
    // A search with no boards only holds postings the user added, so there is nothing to ask. The unattended
    // run leaves out the searches the user switched off; asking for a run includes them.
    const wanted = (await listSearches()).filter(
      (one) => one.criteria.sources.length && (one.daily || !context.unattended),
    )
    for (const search of wanted) {
      const found = await findJobs.run({ search: search.name }, context)
      const reviewed = []
      for (const { job_id } of stopped ? [] : await unreviewed(search.id)) {
        try {
          // Checked once per review, so a review that starts is always finished and paid for in full.
          if (context.unattended) await assertWithinBudget()
          const review = await reviewJob.run(
            { search: search.name, jobId: job_id, again: false },
            { ...context, budgetChecked: true },
          )
          reviewed.push({
            title: review.title,
            company: review.company,
            proof: review.requirements.map((one) => one.status),
          })
        } catch (error) {
          // The budget ends the reviews, not the run: finding and ranking are free and carry on.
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
