import { z } from "zod"

import { rankJobs } from "@/lib/jobs/matches"
import { findJob } from "@/lib/jobs/job"
import { countStaleReviews, saveReview, staleReviews } from "@/lib/jobs/review"
import { listSearches } from "@/lib/jobs/searches"
import { openQuestions, refreshQuestions } from "@/lib/learning/questions"
import { route } from "@/lib/knowledge/route"

import { defineSkill } from "./define"
import type { askGapsResult, reevaluateResult } from "./results"
import { reviewPosting } from "./review-job"

const factsOffered = 4
const questionsShown = 5

export const askGaps = defineSkill({
  name: "ask_gaps",
  description:
    "List the requirements reviews most often leave open, as questions for the user. Free. Use it when they ask what is holding their matches back.",
  input: z.object({}),
  run: async (): Promise<z.infer<typeof askGapsResult>> => {
    await refreshQuestions()
    return { kind: "ask_gaps", questions: await openQuestions(questionsShown) }
  },
})

export const reevaluate = defineSkill({
  name: "reevaluate",
  description:
    "Rank every search again with the user's current facts and learnings, which is free. Give `reviews` to run that many out-of-date reviews again, which costs money, only when the user asks.",
  input: z.object({ reviews: z.number().int().min(0).max(5).default(0) }),
  run: async ({ reviews }, context): Promise<z.infer<typeof reevaluateResult>> => {
    await rankJobs()
    const reviewed = []
    for (const id of await staleReviews(reviews)) {
      const job = await findJob(id)
      if (!job) continue
      const found = await reviewPosting(
        job,
        (text) => route(text, { limit: factsOffered }),
        context,
      )
      await saveReview(job.id, found)
      reviewed.push({
        title: job.title,
        company: job.company,
        proof: found.requirements.map((one) => one.status),
      })
    }
    if (reviewed.length) await refreshQuestions()
    const [stale, searches] = await Promise.all([countStaleReviews(), listSearches()])
    return { kind: "reevaluate", searches: searches.length, stale, reviewed }
  },
})
