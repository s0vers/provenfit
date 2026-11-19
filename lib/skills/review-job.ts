import { z } from "zod"

import { PlainError } from "@/lib/ai/plain"
import { generate } from "@/lib/ai/generate"
import { untrusted } from "@/lib/ai/untrusted"
import { ungrounded } from "@/lib/ai/grounding"
import { statuses, type Requirement, type Review } from "@/lib/jobs/requirement"
import { findJob } from "@/lib/jobs/job"
import { currentReview, saveReview } from "@/lib/jobs/review"
import type { Fact } from "@/lib/knowledge/retrieve"
import { route } from "@/lib/knowledge/route"
import { refreshQuestions } from "@/lib/learning/questions"

import { defineSkill, type SkillContext } from "./define"
import type { reviewJobResult } from "./results"

// A posting's first requirements are the ones it screens on; a longer list mostly repeats them.
const maxRequirements = 8
// The facts offered as possible proof of one requirement.
const factsOffered = 4
const descriptionChars = 12_000

const readSystem = `You list what a job posting requires of a candidate.

Write each requirement as one short phrase of at most eight words, in the posting's own terms:
"Five years of frontend experience", "GraphQL", "Mentoring engineers".
Set "must" to true when the posting requires it and false when it only prefers it.
Give at most ${maxRequirements}, the most decisive first.
Leave out benefits, the company's description of itself, and traits no fact could prove, such as "team player".`

const requirementsRead = z.object({
  requirements: z.array(z.object({ text: z.string().min(1), must: z.boolean() })),
})

const judgeSystem = `You check a candidate against a job's requirements, one requirement at a time.

The facts are listed once, at the top, each with a label such as F3. Under each requirement, "Offered" names
the only facts you may use for it. Decide its status:
- "proven": an offered fact directly supports it. List the labels of those facts in "evidence".
- "open": no offered fact supports it. This is the answer whenever you are unsure.
- "missing": an offered fact shows the candidate does not meet it.

Use nothing beyond the offered facts. A related skill is not proof: React does not prove Vue, and a job title
does not prove a tool. Years count only when a fact states them.
Give "reason" as one short sentence. Then write "summary": one sentence on how the candidate fits this job.`

const verdicts = z.object({
  summary: z.string(),
  verdicts: z.array(
    z.object({
      requirement: z.number().int(),
      status: z.enum(statuses),
      evidence: z.array(z.string()),
      reason: z.string(),
    }),
  ),
})

type Posting = { title: string; company: string; description: string }

/**
 * Reviews a posting against facts: reads its requirements, offers each the closest facts, and asks for a verdict
 * on each. A requirement is only ever proven by a fact that was offered for it; a verdict citing anything else
 * is turned back to open. `lookup` finds the facts for a requirement, which lets the eval supply its own.
 */
export async function reviewPosting(
  posting: Posting,
  lookup: (requirement: string) => Promise<Fact[]>,
  context: SkillContext,
): Promise<Review> {
  const header = `${posting.title} at ${posting.company}`
  const described = untrusted("job_posting", posting.description.slice(0, descriptionChars))
  const read = await generate({
    name: "read-requirements",
    tier: "fast",
    schema: requirementsRead,
    system: `${readSystem}\n\n${described.rule}`,
    prompt: `${header}\n\n${described.block}`,
    timeoutMs: 45_000,
    ...context,
  })
  // A requirement is in the posting's own terms. One naming a tool or a number the posting does not is the
  // model's, not the employer's, and would send the review looking for proof nobody asked for.
  const asked = read.requirements
    .filter((one) => !ungrounded(one.text, [header, posting.description]).length)
    .slice(0, maxRequirements)
  if (!asked.length) return { summary: "The posting states no requirements.", requirements: [] }

  const offered = await Promise.all(asked.map((one) => lookup(one.text)))
  // A fact is often offered for several requirements. It is listed once, under a short label, which is easier for
  // a model to copy exactly than a database id, and each requirement names the labels it was offered.
  const labels = new Map<string, string>()
  const listed: string[] = []
  const labelled = offered.map((facts) =>
    facts.map((fact) => {
      let label = labels.get(fact.id)
      if (!label) {
        label = `F${labels.size + 1}`
        labels.set(fact.id, label)
        listed.push(`${label}: ${fact.text}`)
      }
      return { label, fact }
    }),
  )
  const sections = asked.map(
    (one, index) =>
      `Requirement ${index + 1} (${one.must ? "required" : "preferred"}): ${one.text}\n` +
      (labelled[index].length
        ? `Offered: ${labelled[index].map(({ label }) => label).join(", ")}`
        : "No facts found."),
  )
  const judged = await generate({
    name: "review-job",
    tier: "smart",
    schema: verdicts,
    system: judgeSystem,
    prompt: [header, listed.length ? `Facts:\n${listed.join("\n")}` : "", ...sections]
      .filter(Boolean)
      .join("\n\n"),
    timeoutMs: 90_000,
    ...context,
  })

  const requirements: Requirement[] = asked.map((one, index) => {
    const verdict = judged.verdicts.find((found) => found.requirement === index + 1)
    const evidence = labelled[index]
      .filter(({ label }) => verdict?.evidence.includes(label))
      .map(({ fact }) => ({ factId: fact.id, text: fact.text, source: fact.source }))
    if (!verdict) return { ...one, status: "open", reason: "Not checked.", evidence: [] }
    // Proof is a fact that was offered for this requirement. Without one it is not proven, whatever was said.
    if (verdict.status === "proven" && !evidence.length)
      return { ...one, status: "open", reason: "No fact was cited as proof.", evidence: [] }
    return {
      ...one,
      status: verdict.status,
      reason: verdict.reason,
      evidence: verdict.status === "proven" ? evidence : [],
    }
  })
  return { summary: judged.summary, requirements }
}

export class NoSuchJob extends PlainError {}

export const reviewJob = defineSkill({
  name: "review_job",
  description:
    "Check one posting against the user's facts, requirement by requirement. It costs money the first time; one already reviewed is shown again for free. Set again only when the user asks for a fresh review. Takes the jobId from pick_jobs or read_posting.",
  input: z.object({ jobId: z.uuid(), again: z.boolean().default(false) }),
  run: async ({ jobId, again }, context): Promise<z.infer<typeof reviewJobResult>> => {
    const job = await findJob(jobId)
    if (!job) throw new NoSuchJob("That posting is not stored.")

    const { id, title, company, location, url } = job
    const stored = again ? null : await currentReview(job.id)
    const head = { kind: "review_job" as const, jobId: id, title, company }
    if (stored) return { ...head, location, url, ...stored }

    const found = await reviewPosting(job, (text) => route(text, { limit: factsOffered }), context)
    await saveReview(job.id, found)
    // What this review left open may be worth asking the user about.
    await refreshQuestions()
    return { ...head, location, url, ...found }
  },
})
