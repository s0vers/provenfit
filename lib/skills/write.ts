import { z } from "zod"

import { generate } from "@/lib/ai/generate"
import type { DocumentKind } from "@/lib/applications/document"
import { saveDocument } from "@/lib/applications"
import { findJob } from "@/lib/jobs/review"
import { findSearch } from "@/lib/jobs/searches"
import { retrieve, type Fact } from "@/lib/knowledge/retrieve"

import { checkClaims, draft } from "./check-claims"
import { defineSkill, type SkillContext } from "./define"
import { NoSuchSearch } from "./find-jobs"
import type { documentResult } from "./results"
import { NoSuchJob } from "./review-job"

// The facts closest to the posting. A whole career rarely needs more, and a short list keeps the writer on what
// matters for this job.
const factsOffered = 40
const descriptionChars = 8000

const shared = `Use only the facts given. Each has a label such as F3.
You may reword, reorder and emphasise what the facts say, to suit this job. You may not add to them: no number,
tool, employer, title, length of time or outcome that a fact does not state, and no stronger claim than a fact
makes. If the job asks for something no fact covers, leave it out.
After every line, list in "facts" the labels of the facts that line rests on.
Do not write the candidate's name or contact details; they are added afterwards.`

const instructions: Record<DocumentKind, string> = {
  resume: `You write a resume for one job, from facts about the candidate.

${shared}

Use these sections, leaving out any with nothing to say: "Summary" (two or three lines), "Experience" (for each
role, one line naming the title, employer and dates as the facts give them, then its achievements as separate
lines, most relevant to this job first), "Skills" (one line per group), "Education".
Write lines an applicant tracking system reads well: plain sentences, the posting's own words for a skill when a
fact supports it, no tables or symbols.`,
  cover_letter: `You write a cover letter for one job, from facts about the candidate.

${shared}

Write four short paragraphs as sections with an empty heading: an opening that names the role, two paragraphs
each built on the candidate's most relevant proven work, and a closing. Each sentence is one line.
A greeting, a sign-off, or a sentence about the company taken from its posting cites no facts.
Write plainly, in the first person, as a person would. No flattery and no claims of passion.`,
}

type Posting = { title: string; company: string; description: string }

/**
 * Writes one document for a posting from the facts offered, then puts it through the claim check. What comes
 * back holds only lines that are proven or claim nothing. The eval calls this directly with its own facts.
 */
export async function writeDocument(
  kind: DocumentKind,
  posting: Posting,
  facts: Fact[],
  context: SkillContext,
) {
  const labelled = new Map(facts.map((fact, index) => [`F${index + 1}`, fact]))
  const written = await generate({
    name: kind === "resume" ? "build-resume" : "write-cover-letter",
    tier: "mid",
    schema: draft,
    system: instructions[kind],
    prompt: [
      `The job: ${posting.title} at ${posting.company}`,
      posting.description.slice(0, descriptionChars),
      "The facts:",
      ...[...labelled].map(([label, fact]) => `${label}: ${fact.text}`),
    ].join("\n\n"),
    timeoutMs: 120_000,
    ...context,
  })
  return checkClaims(written, labelled, context)
}

const names: Record<DocumentKind, "build_resume" | "write_cover_letter"> = {
  resume: "build_resume",
  cover_letter: "write_cover_letter",
}

const writer = (kind: DocumentKind, description: string) =>
  defineSkill({
    name: names[kind],
    description,
    input: z.object({ search: z.string().min(1), jobId: z.uuid() }),
    run: async ({ search: name, jobId }, context): Promise<z.infer<typeof documentResult>> => {
      const search = await findSearch(name)
      if (!search) throw new NoSuchSearch(`There is no search called "${name}".`)
      const job = await findJob(jobId)
      if (!job) throw new NoSuchJob("That posting is not stored.")

      const facts = await retrieve(`${job.title}\n${job.description}`.slice(0, 2000), {
        limit: factsOffered,
      })
      const { document, removed } = await writeDocument(kind, job, facts, context)
      if (!(await saveDocument(search.id, job.id, kind, document, removed)))
        throw new NoSuchJob(`That posting is not in the search "${search.name}".`)
      const { id, title, company } = job
      return { kind: names[kind], jobId: id, title, company, document, removed }
    },
  })

export const buildResume = writer(
  "resume",
  "Write a resume tailored to one posting, from the user's facts only. Every line is checked against the facts it cites, and a line that cannot be proven is removed. It costs two model calls, so use it when the user asks for a resume for a job.",
)

export const writeCoverLetter = writer(
  "cover_letter",
  "Write a cover letter for one posting, from the user's facts only. Every line is checked against the facts it cites, and a line that cannot be proven is removed. It costs two model calls, so use it when the user asks for a cover letter for a job.",
)
