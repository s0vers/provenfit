import { z } from "zod"

import { query } from "@/lib/db/client"
import { rankAllSearches } from "@/lib/jobs/matches"
import { findJob, saveReview } from "@/lib/jobs/review"
import { openQuestions, refreshQuestions } from "@/lib/learning/questions"
import { retrieve } from "@/lib/knowledge/retrieve"

import { defineSkill } from "./define"
import type { askGapsResult, reevaluateResult } from "./results"
import { reviewPosting } from "./review-job"

// The facts offered per requirement, as in review_job.
const factsOffered = 4
const questionsShown = 5

export const askGaps = defineSkill({
  name: "ask_gaps",
  description:
    "List the requirements that reviews most often leave open, as questions for the user. Each yes becomes a fact. It asks no model, so it is free. Use it when the user asks what they could add or what is holding their matches back.",
  input: z.object({}),
  run: async (): Promise<z.infer<typeof askGapsResult>> => {
    await refreshQuestions()
    return { kind: "ask_gaps", questions: await openQuestions(questionsShown) }
  },
})

export const reevaluate = defineSkill({
  name: "reevaluate",
  description:
    "Rank every search again with the user's current facts and learnings, which is free, and say how many reviews are out of date. Give `reviews` to run the best of those reviews again, which costs a model call each, when the user asks for it.",
  input: z.object({ reviews: z.number().int().min(0).max(5).default(0) }),
  run: async ({ reviews }, context): Promise<z.infer<typeof reevaluateResult>> => {
    await rankAllSearches()
    // The out-of-date reviews most worth running again are those of the best-ranked postings.
    const stale = await query<{ search_id: string; job_id: string }>(
      `select m.search_id, m.job_id from matches m
       where m.stale and m.review is not null
       order by m.rank desc, m.id limit $1`,
      [reviews],
    )
    const reviewed = []
    for (const match of stale) {
      const job = await findJob(match.job_id)
      if (!job) continue
      const found = await reviewPosting(
        job,
        (text) => retrieve(text, { limit: factsOffered }),
        context,
      )
      await saveReview(match.search_id, match.job_id, found)
      reviewed.push({
        title: job.title,
        company: job.company,
        proof: found.requirements.map((one) => one.status),
      })
    }
    if (reviewed.length) await refreshQuestions()
    const [{ remaining, searches }] = await query<{ remaining: number; searches: number }>(
      `select (select count(*) from matches where stale and review is not null)::int as remaining,
              (select count(*) from searches)::int as searches`,
    )
    return { kind: "reevaluate", searches, stale: remaining, reviewed }
  },
})
