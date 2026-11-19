import { z } from "zod"

import { generate } from "@/lib/ai/generate"
import { ungrounded } from "@/lib/ai/grounding"
import { untrusted } from "@/lib/ai/untrusted"
import { currentDocument, saveDocument } from "@/lib/applications"
import { fitOnePage } from "@/lib/applications/fit"
import { datesOf, type DocumentKind, type Section } from "@/lib/applications/document"
import { findJob } from "@/lib/jobs/job"
import { readBase, type Entry } from "@/lib/knowledge/entries"
import type { Fact } from "@/lib/knowledge/retrieve"
import { route } from "@/lib/knowledge/route"
import { getSetting } from "@/lib/settings"

import { checkClaims, draft, placed, type PlacedDraft } from "./check-claims"
import { defineSkill, type SkillContext } from "./define"
import type { documentResult } from "./results"
import { NoSuchJob } from "./review-job"

const descriptionChars = 8000
// The facts closest to the posting that a cover letter is written from, and that a resume's projects are
// ranked by. A whole career rarely needs more.
const routed = 40
// The facts that belong to no role or project offered to a resume's summary and skills.
const looseOffered = 10
// A resume offers its writer the projects closest to the posting, and shows two or three of them.
const projectsOffered = 5
const limits = {
  resume: { projects: 3, lines: 3 },
  cv: { projects: Infinity, lines: 5 },
}

const shared = `Use only the facts given. Each has a label such as F3.
You may reword, reorder and emphasise what the facts say, to suit this job. You may not add to them: no number,
tool, employer, title, length of time or outcome that a fact does not state, and no stronger claim than a fact
makes. If the job asks for something no fact covers, leave it out.
After every line, list in "facts" the labels of the facts that line rests on.
Do not write the candidate's name or contact details; they are added afterwards.`

const fromBase = `The facts are grouped by the part of the candidate's background they belong to, each with a label
such as E2: a role, a project, a group of skills, the summary, or education. Their titles, employers, places and
dates are printed from those labels and never by you.

Write "summary" as two or three lines. Write "skills" as labelled groups, most relevant to this job first, using
the candidate's own groups when they are given and up to four groups of your own naming when they are not; list
only skills a fact states. List every skill this job asks for that a fact states, in the group it fits, and add
that fact's label to the group's "facts". Under "entries", give each role and each project you show by its label, with its
lines most relevant to this job first, in the posting's words where a fact supports them.
A line under a role or project rests only on that role's or project's own facts, never on another's. Do not
write a line that only restates a role's title, employer, place or dates. Each line is under 30 words.
Write lines an applicant tracking system reads well: plain sentences, no tables or symbols.`

const instructions = {
  resume: `You write a one-page resume for one job, from facts about the candidate.

${shared}

${fromBase}

Show every role, with up to three lines each, and the two or three projects that best fit this job, with up to
three lines each.`,
  cv: `You write a full CV, from facts about the candidate.

${shared}

${fromBase}

A CV is complete where a resume is selective: show every role and every project, with up to five lines each.`,
  cover_letter: `You write a cover letter for one job, from facts about the candidate.

${shared}

Each fact may name the role or project it belongs to; write of the work there, not as if it were done anywhere
else. Write four short paragraphs as sections with an empty heading: an opening that names the role, two
paragraphs each built on the candidate's most relevant proven work, and a closing. Each sentence is one line.
A greeting, a sign-off, or a sentence about the company taken from its posting cites no facts.
Write plainly, in the first person, as a person would. No flattery and no claims of passion.`,
}

const line = z.object({ text: z.string().min(1), facts: z.array(z.string()) })

/** What a writer returns for a resume or CV: lines only. Every header is printed from the user's entries. */
const cut = z.object({
  summary: z.array(line),
  skills: z.array(
    z.object({ group: z.string(), items: z.array(z.string()), facts: z.array(z.string()) }),
  ),
  entries: z.array(z.object({ entry: z.string(), lines: z.array(line) })),
})

type Posting = { title: string; company: string; description: string }

/** What an entry is called wherever a writer or a reason names it. */
const nameOf = (entry: Entry) =>
  entry.kind === "role" && entry.organisation
    ? `${entry.title} at ${entry.organisation}`
    : entry.title

const headings: Record<Exclude<Section["kind"], "plain">, string> = {
  summary: "Summary",
  skills: "Technical Skills",
  roles: "Experience",
  projects: "Projects",
  education: "Education",
}
const sectionOf = {
  summary: "summary",
  skills: "skills",
  role: "roles",
  project: "projects",
  education: "education",
} as const

/**
 * The projects in the order they suit a posting: by how many of each one's facts the posting brings back, and
 * how near the top. A posting that brings back none leaves them in the user's own order.
 */
function rankProjects(projects: Entry[], close: Fact[]) {
  const score = (project: Entry) =>
    close.reduce((sum, fact, at) => sum + (fact.entryId === project.id ? 1 / (at + 1) : 0), 0)
  return projects
    .map((project) => ({ project, score: score(project) }))
    .sort((a, b) => b.score - a.score || a.project.position - b.project.position)
    .map(({ project }) => project)
}

/**
 * Cuts a resume or CV for a posting from the user's base: every role and qualification, the projects that suit
 * it, their skills and summary, and the loose facts closest to the posting. The writer chooses and words the
 * lines; the headers, the order of sections and roles, and which entry a line sits under come from the base.
 */
async function cutFromBase(
  kind: "resume" | "cv",
  posting: Posting,
  context: SkillContext,
  { base, close }: { base: Entry[]; close: Fact[] },
) {
  const of = (wanted: Entry["kind"]) => base.filter((entry) => entry.kind === wanted)
  const projects = rankProjects(of("project"), close)
  const offered = base.filter(
    (entry) =>
      entry.kind !== "project" ||
      projects.indexOf(entry) < (kind === "resume" ? projectsOffered : Infinity),
  )
  const loose = close.filter((fact) => !fact.entryId).slice(0, looseOffered)

  const facts = new Map<string, Fact>()
  const label = (fact: Fact) => {
    const name = `F${facts.size + 1}`
    facts.set(name, fact)
    return `${name}: ${fact.text}`
  }
  const entryLabels = new Map(offered.map((entry, index) => [`E${index + 1}`, entry]))
  const listing = [
    ...[...entryLabels].flatMap(([name, entry]) => [
      `${name}: ${entry.kind}, ${[nameOf(entry), datesOf(entry).replace(" – ", " to ")].filter(Boolean).join(", ")}`,
      ...entry.facts.map(label),
    ]),
    ...(loose.length ? ["Facts that belong to no role or project:", ...loose.map(label)] : []),
  ]
  const described = untrusted("job_posting", posting.description.slice(0, descriptionChars))
  const written = await generate({
    name: kind === "resume" ? "build-resume" : "build-cv",
    tier: "mid",
    effort: "medium",
    schema: cut,
    system: `${instructions[kind]}\n\n${described.rule}`,
    prompt: [
      `The job: ${posting.title} at ${posting.company}`,
      described.block,
      "The candidate's background:",
      ...listing,
    ].join("\n\n"),
    timeoutMs: 120_000,
    ...context,
  })

  // A skill group's label claims nothing, but each skill in it must be stated by a fact it cites. It is read
  // inside a sentence, since a sentence's first word is never taken for a name.
  const skillLines = written.skills.flatMap((group) => {
    const support = group.facts.flatMap((name) => facts.get(name)?.text ?? [])
    const items = group.items.filter(
      (item) => item.trim() && !ungrounded(`Uses ${item}.`, support).length,
    )
    return items.length && group.group.trim()
      ? [{ text: `${group.group.trim()}: ${items.join(", ")}`, facts: group.facts }]
      : []
  })
  const linesFor = new Map(
    written.entries.flatMap(({ entry, lines }) => {
      const found = entryLabels.get(entry)
      return found ? [[found.id, lines.slice(0, limits[kind].lines)] as const] : []
    }),
  )
  const chosen = projects
    .filter((project) => linesFor.has(project.id))
    .slice(0, limits[kind].projects)
  const shown = (entry: Entry) =>
    entry.kind === "role" || entry.kind === "education" || chosen.includes(entry)

  // Sections in the order the user's own resume gives them, each first met at its first entry. A summary and
  // skills are written from loose facts when the base has none, at the top.
  const order = [
    ...new Set([
      ...(of("summary").length ? [] : (["summary"] as const)),
      ...(of("skills").length ? [] : (["skills"] as const)),
      ...base.map((entry) => sectionOf[entry.kind]),
    ]),
  ]
  const sections = order.flatMap((section): PlacedDraft["sections"] => {
    const heading = headings[section]
    if (section === "summary")
      return written.summary.length
        ? [{ heading, kind: section, lines: written.summary, entries: [] }]
        : []
    if (section === "skills")
      return skillLines.length ? [{ heading, kind: section, lines: skillLines, entries: [] }] : []
    const entries = offered
      .filter((entry) => sectionOf[entry.kind] === section && shown(entry))
      .map((entry) => ({
        id: entry.id,
        title: entry.title,
        organisation: entry.organisation,
        place: entry.place,
        starts: entry.starts,
        ends: entry.ends,
        link: entry.link,
        // A qualification is copied whole: its header says all there is.
        lines: section === "education" ? [] : (linesFor.get(entry.id) ?? []),
      }))
    return entries.length ? [{ heading, kind: section, lines: [], entries }] : []
  })
  const names = new Map(base.map((entry) => [entry.id, nameOf(entry)]))
  // The job's own title and company may be named in a line without a fact behind them.
  return checkClaims({ sections }, facts, context, {
    alsoKnown: `${posting.title} ${posting.company}`,
    entries: names,
  })
}

/**
 * Writes one document for a posting, then puts it through the claim check. What comes back holds only lines that
 * are proven or claim nothing. A resume or CV is cut from the user's base; a cover letter is written from the
 * facts closest to the posting, each named with the role or project it belongs to. The eval passes its own base.
 */
export async function writeDocument(
  kind: DocumentKind,
  posting: Posting,
  context: SkillContext,
  given?: { base: Entry[]; close: Fact[] },
) {
  const { base, close } = given ?? {
    base: await readBase(),
    close: await route(`${posting.title}\n${posting.description}`, { limit: routed }),
  }
  if (kind !== "cover_letter") return cutFromBase(kind, posting, context, { base, close })

  const names = new Map(base.map((entry) => [entry.id, nameOf(entry)]))
  const labelled = new Map(close.map((fact, index) => [`F${index + 1}`, fact]))
  const described = untrusted("job_posting", posting.description.slice(0, descriptionChars))
  const written = await generate({
    name: "write-cover-letter",
    tier: "mid",
    effort: "medium",
    schema: draft,
    system: `${instructions.cover_letter}\n\n${described.rule}`,
    prompt: [
      `The job: ${posting.title} at ${posting.company}`,
      described.block,
      "The facts:",
      ...[...labelled].map(([name, fact]) => {
        const about = fact.entryId && names.get(fact.entryId)
        return `${name}${about ? ` (${about})` : ""}: ${fact.text}`
      }),
    ].join("\n\n"),
    timeoutMs: 120_000,
    ...context,
  })
  return checkClaims(placed(written), labelled, context, {
    alsoKnown: `${posting.title} ${posting.company}`,
  })
}

const names: Record<DocumentKind, "build_resume" | "build_cv" | "write_cover_letter"> = {
  resume: "build_resume",
  cv: "build_cv",
  cover_letter: "write_cover_letter",
}

// What one document and its claim check usually take on the middle tier, from the size of their prompts: the
// facts offered and the posting in, the document out, then the document and its facts in again for the check.
// #87 measured a cover letter at $0.026 to $0.031 through the gateway, which these come to.
const typical: Record<DocumentKind, { input: number; output: number }> = {
  resume: { input: 7000, output: 2500 },
  cv: { input: 9000, output: 4000 },
  cover_letter: { input: 6500, output: 1500 },
}

const writer = (kind: DocumentKind, description: string) =>
  defineSkill({
    name: names[kind],
    description,
    input: z.object({ jobId: z.uuid(), again: z.boolean().default(false) }),
    // A document already written is shown again for free, unless a new one is asked for.
    cost: {
      typical: { mid: typical[kind] },
      free: async ({ jobId, again }) => !again && (await currentDocument(jobId, kind)) !== null,
    },
    run: async ({ jobId, again }, context): Promise<z.infer<typeof documentResult>> => {
      const job = await findJob(jobId)
      if (!job) throw new NoSuchJob("That posting is not stored.")

      const { id, title, company } = job
      const stored = again ? null : await currentDocument(job.id, kind)
      if (stored) return { kind: names[kind], jobId: id, title, company, ...stored }

      const written = await writeDocument(kind, job, context)
      const { removed } = written
      // A resume is one page; what it took to fit is kept with the document, and a CV runs as long as it needs.
      const { document, trimmed, pages } =
        kind === "resume"
          ? await fitOnePage(written.document, (await getSetting("contact")) ?? {})
          : { ...written, trimmed: [], pages: 1 }
      await saveDocument(job.id, kind, document, removed, { trimmed, pages })
      return { kind: names[kind], jobId: id, title, company, document, removed, trimmed, pages }
    },
  })

export const buildResume = writer(
  "resume",
  "Write a resume for one posting from the user's facts only; a line that cannot be proven is removed. One already written is shown again for free. Set again only when the user asks for a new version.",
)

export const buildCv = writer(
  "cv",
  "Write a full CV for one posting from the user's facts only; a line that cannot be proven is removed. One already written is shown again for free. Set again only when the user asks for a new version.",
)

export const writeCoverLetter = writer(
  "cover_letter",
  "Write a cover letter for one posting from the user's facts only; a line that cannot be proven is removed. One already written is shown again for free. Set again only when the user asks for a new version.",
)
