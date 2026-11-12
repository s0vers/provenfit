import { z } from "zod"

import { generate } from "@/lib/ai/generate"
import { rankMatches } from "@/lib/jobs/matches"
import { findJob } from "@/lib/jobs/review"
import { findSearch } from "@/lib/jobs/searches"
import { rejectMatch } from "@/lib/learning/feedback"
import { proposeLearning } from "@/lib/learning/learnings"

import { defineSkill, type SkillContext } from "./define"
import { NoSuchSearch } from "./find-jobs"
import type { learnFromFeedbackResult } from "./results"
import { NoSuchJob } from "./review-job"

const system = `A job seeker said a job posting is not a fit, and gave a reason. Decide whether the reason is a
general preference that should shape which other jobs they are shown.

Set "learn" to true only for a preference that applies beyond this one job: a kind of work, a working
arrangement, a kind of employer, a technology, a location rule. Set it to false for something about this one
company or posting, such as a rude recruiter, a low salary for this role, or having already applied.

When "learn" is true:
- "statement": the preference in a few plain words, as a rule: "Avoid on-call roles", "Prefer remote roles".
- "direction": "avoid" if postings like this should rank lower, "prefer" if they should rank higher.
- "terms": two to five words or short phrases that a posting would contain if the rule applies to it, as
  postings write them: "on-call", "pager duty". They are matched as whole words, so give the usual spellings.
When "learn" is false, give an empty statement and no terms.`

const proposal = z.object({
  learn: z.boolean(),
  statement: z.string(),
  direction: z.enum(["avoid", "prefer"]),
  terms: z.array(z.string().min(1)),
})

/** The model step on its own, which is what the skill's eval measures. It stores nothing. */
export async function proposeFrom(
  posting: { title: string; company: string },
  reason: string,
  context: SkillContext,
) {
  const proposed = await generate({
    name: "learn-from-feedback",
    tier: "fast",
    schema: proposal,
    system,
    prompt: `The posting: ${posting.title} at ${posting.company}\nThe reason: ${reason}`,
    timeoutMs: 30_000,
    ...context,
  })
  const terms = [...new Set(proposed.terms.map((term) => term.trim().toLowerCase()))].filter(
    Boolean,
  )
  // A rule with no words to find it by could never act, so it is not worth proposing.
  if (!proposed.learn || !proposed.statement.trim() || !terms.length) return null
  return { statement: proposed.statement.trim(), direction: proposed.direction, terms }
}

export const learnFromFeedback = defineSkill({
  name: "learn_from_feedback",
  description:
    "Record that the user said a posting is not a fit, with their reason in their own words if they gave one. The posting leaves their lists. A reason that is a general preference becomes a proposed learning, which does nothing until the user approves it.",
  input: z.object({
    search: z.string().min(1),
    jobId: z.uuid(),
    reason: z.string().min(1).optional(),
  }),
  run: async (
    { search: name, jobId, reason },
    context,
  ): Promise<z.infer<typeof learnFromFeedbackResult>> => {
    const search = await findSearch(name)
    if (!search) throw new NoSuchSearch(`There is no search called "${name}".`)
    const job = await findJob(jobId)
    if (!job) throw new NoSuchJob("That posting is not stored.")
    const feedbackId = await rejectMatch(search.id, job.id, reason ?? null)
    if (!feedbackId) throw new NoSuchJob(`That posting is not in the search "${search.name}".`)

    const proposed = reason ? await proposeFrom(job, reason, context) : null
    const learningId = proposed ? await proposeLearning(proposed, feedbackId) : null
    // With or without a reason, postings much like this one now rank lower.
    await rankMatches(search.id)
    return {
      kind: "learn_from_feedback",
      title: job.title,
      company: job.company,
      reason: reason ?? null,
      proposed: proposed && learningId ? { id: learningId, ...proposed } : null,
    }
  },
})
