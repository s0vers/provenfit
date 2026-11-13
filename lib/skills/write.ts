import { z } from "zod"

import { generate } from "@/lib/ai/generate"
import { untrusted } from "@/lib/ai/untrusted"
import type { DocumentKind } from "@/lib/applications/document"
import { currentDocument, saveDocument } from "@/lib/applications"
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
const factsOffered: Record<DocumentKind, number> = { resume: 40, cover_letter: 40, cv: 80 }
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
  cv: `You write a full CV, from facts about the candidate.

${shared}

A CV is complete where a resume is selective: include every role, project, qualification and publication the
facts give, under "Summary", "Experience", "Projects", "Skills" and "Education", leaving out any section with
nothing to say. For each role, one line naming the title, employer and dates as the facts give them, then its
achievements as separate lines. Put what this job asks for first within each section.
Write plain sentences with no tables or symbols.`,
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
  const described = untrusted("job_posting", posting.description.slice(0, descriptionChars))
  const written = await generate({
    name: names[kind].replace("_", "-").replace("_", "-"),
    tier: "mid",
    effort: "medium",
    schema: draft,
    system: `${instructions[kind]}\n\n${described.rule}`,
    prompt: [
      `The job: ${posting.title} at ${posting.company}`,
      described.block,
      "The facts:",
      ...[...labelled].map(([label, fact]) => `${label}: ${fact.text}`),
    ].join("\n\n"),
    timeoutMs: 120_000,
    ...context,
  })
  // The job's own title and company may be named in a line without a fact behind them.
  return checkClaims(written, labelled, context, `${posting.title} ${posting.company}`)
}

const names: Record<DocumentKind, "build_resume" | "build_cv" | "write_cover_letter"> = {
  resume: "build_resume",
  cv: "build_cv",
  cover_letter: "write_cover_letter",
}

const writer = (kind: DocumentKind, description: string) =>
  defineSkill({
    name: names[kind],
    description,
    input: z.object({
      search: z.string().min(1),
      jobId: z.uuid(),
      again: z.boolean().default(false),
    }),
    run: async (
      { search: name, jobId, again },
      context,
    ): Promise<z.infer<typeof documentResult>> => {
      const search = await findSearch(name)
      if (!search) throw new NoSuchSearch(`There is no search called "${name}".`)
      const job = await findJob(jobId)
      if (!job) throw new NoSuchJob("That posting is not stored.")

      const { id, title, company } = job
      const stored = again ? null : await currentDocument(search.id, job.id, kind)
      if (stored)
        return { kind: names[kind], search: search.name, jobId: id, title, company, ...stored }

      const facts = await retrieve(`${job.title}\n${job.description}`.slice(0, 2000), {
        limit: factsOffered[kind],
      })
      const { document, removed } = await writeDocument(kind, job, facts, context)
      if (!(await saveDocument(search.id, job.id, kind, document, removed)))
        throw new NoSuchJob(`That posting is not in the search "${search.name}".`)
      return {
        kind: names[kind],
        search: search.name,
        jobId: id,
        title,
        company,
        document,
        removed,
      }
    },
  })

export const buildResume = writer(
  "resume",
  "Write a resume tailored to one posting, from the user's facts only. Every line is checked against the facts it cites, and a line that cannot be proven is removed. It costs two model calls the first time; one already written is shown again for nothing unless the user's facts changed. Set again to true only when the user asks for a new version. Use it when the user asks for a resume for a job.",
)

export const buildCv = writer(
  "cv",
  "Write a full CV for one posting, from the user's facts only: everything the facts give, ordered for this job. Every line is checked against the facts it cites, and a line that cannot be proven is removed. It costs two model calls the first time; one already written is shown again for nothing unless the user's facts changed. Set again to true only when the user asks for a new version. Use it when the user asks for a CV.",
)

export const writeCoverLetter = writer(
  "cover_letter",
  "Write a cover letter for one posting, from the user's facts only. Every line is checked against the facts it cites, and a line that cannot be proven is removed. It costs two model calls the first time; one already written is shown again for nothing unless the user's facts changed. Set again to true only when the user asks for a new version. Use it when the user asks for a cover letter for a job.",
)
