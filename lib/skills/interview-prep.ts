import { z } from "zod"

import { generate } from "@/lib/ai/generate"
import { untrusted } from "@/lib/ai/untrusted"
import { savePrep, setStage } from "@/lib/applications"
import type { Review } from "@/lib/jobs/requirement"
import { findReview } from "@/lib/jobs/review"
import type { Fact } from "@/lib/knowledge/retrieve"
import { route } from "@/lib/knowledge/route"

import { checkClaims } from "./check-claims"
import { defineSkill, type SkillContext } from "./define"
import type { interviewPrepResult } from "./results"
import { jobWithPosting } from "./review-job"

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

Each point answers its own question. A fact that is true but answers something else is not a point: translating
an interface into a language does not show that the candidate speaks it. When no fact answers a question, give
no points for it. Do not suggest what the candidate could claim. A question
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

  const asked = written.questions.filter((one) => one.question.trim())
  const { document } = await checkClaims(
    {
      sections: asked.map((one, index) => ({
        heading: String(index),
        kind: "plain",
        lines: one.points,
        question: one.question.trim(),
        entries: [],
      })),
    },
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
    "Prepare the user for an interview for one job: likely questions, each with what to say from their facts. It costs money, so use it when they have an interview or ask to prepare.",
  input: z.object({ jobId: z.uuid() }),
  cost: { typical: { smart: { input: 4000, output: 2500 } } },
  run: async ({ jobId }, context): Promise<z.infer<typeof interviewPrepResult>> => {
    const job = await jobWithPosting(jobId)

    const facts = await route(`${job.title}\n${job.description}`, {
      limit: factsOffered,
    })
    const questions = await prepareInterview(job, await findReview(job.id), facts, context)
    if (!(await savePrep(job.id, { questions }))) {
      await setStage(job.id, "interview")
      await savePrep(job.id, { questions })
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
