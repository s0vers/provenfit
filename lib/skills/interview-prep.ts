import { z } from "zod"

import { generate } from "@/lib/ai/generate"
import { untrusted } from "@/lib/ai/untrusted"
import { savePrep, setStage } from "@/lib/applications"
import type { Review } from "@/lib/jobs/requirement"
import { findJob, findReview } from "@/lib/jobs/review"
import { findSearch } from "@/lib/jobs/searches"
import { retrieve, type Fact } from "@/lib/knowledge/retrieve"

import { checkClaims } from "./check-claims"
import { defineSkill, type SkillContext } from "./define"
import { NoSuchSearch } from "./find-jobs"
import type { interviewPrepResult } from "./results"
import { NoSuchJob } from "./review-job"

const factsOffered = 30
const descriptionChars = 6000

const system = `You prepare a candidate for an interview for one job.

Write six to eight questions an interviewer for this job is likely to ask. Tie each to what the job requires,
and say in "about" which requirement or part of the posting it comes from. Include the requirements marked
"open" or "missing": an interviewer will probe exactly those.

For each question give "points": what the candidate should say, each point one short sentence in the first
person. Build points only from the facts given, which carry labels such as F3, and list in "facts" the labels a
point rests on. You may reword and connect the facts. You may not add a number, tool, employer, length of time
or outcome that a fact does not state.

When no fact covers a question, give no points for it. Do not suggest what the candidate could claim. A question
with no points tells the candidate where they need a real answer of their own.`

const prepared = z.object({
  questions: z.array(
    z.object({
      question: z.string().min(1),
      about: z.string(),
      points: z.array(z.object({ text: z.string().min(1), facts: z.array(z.string()) })),
    }),
  ),
})

type Posting = { title: string; company: string; description: string }

/**
 * Questions for one job with what to say to each, built only from facts. The points go through the same claim
 * check as a resume, so a point that is not backed by a fact it cites is removed. A question left with no
 * points is kept: it shows the candidate where they have nothing proven to say.
 */
export async function prepareInterview(
  posting: Posting,
  reviewed: Review | null,
  facts: Fact[],
  context: SkillContext,
) {
  const labelled = new Map(facts.map((fact, index) => [`F${index + 1}`, fact]))
  const requirements = reviewed?.requirements.length
    ? `The requirements, as reviewed:\n${reviewed.requirements
        .map((one) => `- ${one.text} (${one.status})`)
        .join("\n")}`
    : ""
  const described = untrusted("job_posting", posting.description.slice(0, descriptionChars))
  const written = await generate({
    name: "interview-prep",
    tier: "smart",
    schema: prepared,
    system: `${system}\n\n${described.rule}`,
    prompt: [
      `The job: ${posting.title} at ${posting.company}`,
      described.block,
      requirements,
      "The facts:",
      ...[...labelled].map(([label, fact]) => `${label}: ${fact.text}`),
    ]
      .filter(Boolean)
      .join("\n\n"),
    timeoutMs: 120_000,
    ...context,
  })

  // Each question's points are one section of a draft, so the claim check reads them like any document.
  const asked = written.questions.filter((one) => one.question.trim())
  const { document } = await checkClaims(
    { sections: asked.map((one, index) => ({ heading: String(index), lines: one.points })) },
    labelled,
    context,
  )
  const kept = new Map(document.sections.map((section) => [section.heading, section.lines]))
  return asked.map((one, index) => ({
    question: one.question.trim(),
    about: one.about.trim(),
    points: kept.get(String(index)) ?? [],
  }))
}

export const interviewPrep = defineSkill({
  name: "interview_prep",
  description:
    "Prepare the user for an interview for one job: the questions they are likely to be asked, and for each one what to say, built only from their facts. A question with nothing proven to say is shown as such. It costs two model calls, so use it when the user has an interview or asks to prepare.",
  input: z.object({ search: z.string().min(1), jobId: z.uuid() }),
  run: async ({ search: name, jobId }, context): Promise<z.infer<typeof interviewPrepResult>> => {
    const search = await findSearch(name)
    if (!search) throw new NoSuchSearch(`There is no search called "${name}".`)
    const job = await findJob(jobId)
    if (!job) throw new NoSuchJob("That posting is not stored.")

    const facts = await retrieve(`${job.title}\n${job.description}`.slice(0, 2000), {
      limit: factsOffered,
    })
    const questions = await prepareInterview(
      job,
      await findReview(search.id, job.id),
      facts,
      context,
    )
    // Prep is kept on the application. Someone preparing has one, even if they wrote the documents elsewhere.
    if (!(await savePrep(search.id, job.id, { questions }))) {
      if (!(await setStage(search.id, job.id, "interview")))
        throw new NoSuchJob(`That posting is not in the search "${search.name}".`)
      await savePrep(search.id, job.id, { questions })
    }
    return {
      kind: "interview_prep",
      jobId: job.id,
      title: job.title,
      company: job.company,
      questions,
    }
  },
})
