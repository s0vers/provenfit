import { z } from "zod"

import { generate } from "@/lib/ai/generate"
import { ungrounded } from "@/lib/ai/grounding"
import { untrusted } from "@/lib/ai/untrusted"
import { currentDocument, saveDocument } from "@/lib/applications"
import { fitOnePage } from "@/lib/applications/fit"
import {
  datesOf,
  type DocumentEntry,
  type DocumentKind,
  type Line,
  type RemovedLine,
  type Section,
  type WrittenDocument,
} from "@/lib/applications/document"
import { categories, technologies } from "@/lib/jobs/technologies"
import { readBase, type Entry } from "@/lib/knowledge/entries"
import { names as namesIn } from "@/lib/knowledge/map"
import type { Fact } from "@/lib/knowledge/retrieve"
import { route } from "@/lib/knowledge/route"
import { getSetting } from "@/lib/settings"

import { checkClaims, draft, placed, type PlacedDraft } from "./check-claims"
import { defineSkill, type SkillContext } from "./define"
import type { documentResult } from "./results"
import { jobWithPosting } from "./review-job"

const descriptionChars = 8000
const closestFactsOffered = 40
const looseOffered = 10
const projectsOffered = 5
const limits = {
  resume: { projects: 3, lines: 3, fewestProjects: 2 },
  cv: { projects: Infinity, lines: 5, fewestProjects: Infinity },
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

const cutFor = (labels: string[]) =>
  z.object({
    summary: z.array(line),
    skills: z.array(
      z.object({ group: z.string(), items: z.array(z.string()), facts: z.array(z.string()) }),
    ),
    entries: z.array(
      z.object({
        entry: z.string().describe(`The entry's label alone, one of ${labels.join(", ")}`),
        lines: z.array(line),
      }),
    ),
  })

type Posting = { title: string; company: string; description: string }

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
type Drawn = (typeof sectionOf)[keyof typeof sectionOf]
const usualOrder: Drawn[] = ["summary", "skills", "roles", "projects", "education"]

function sectionOrder(base: Entry[]) {
  const order = [
    ...new Set(base.filter((entry) => !entry.repository).map((entry) => sectionOf[entry.kind])),
  ]
  for (const [at, section] of usualOrder.entries()) {
    if (order.includes(section)) continue
    const after = usualOrder
      .slice(0, at)
      .filter((one) => order.includes(one))
      .at(-1)
    order.splice(after ? order.indexOf(after) + 1 : 0, 0, section)
  }
  return order
}

const kindsOfSkill = new Set([
  ...categories.map((category) => category.toLowerCase()),
  "and",
  "tools",
  "skills",
  "frameworks",
  "libraries",
  "other",
])

const namesOnlyAKind = (label: string) => {
  const words = label.toLowerCase().match(/\p{L}+/gu) ?? []
  return words.length > 0 && words.every((word) => kindsOfSkill.has(word))
}

type SkillGroup = { group: string; items: string[]; facts: string[] }

const groupKey = (name: string) =>
  name
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()

const categoryOf = (item: string) =>
  technologies.find((tool) =>
    [tool.name, ...tool.spellings].some((spelling) => namesIn(`Uses ${item}.`, spelling)),
  )?.category

function intoOwnGroups(written: SkillGroup[], own: Entry[]) {
  const unplaced: string[] = []
  if (!own.length) return { groups: written, unplaced }
  const categories = new Map(
    own.map((entry) => [
      entry.title,
      [entry.title, ...entry.facts.map((fact) => fact.text)]
        .join(", ")
        .split(/[,:;]/)
        .flatMap((item) => categoryOf(item.trim()) ?? []),
    ]),
  )
  const filed = new Map<string, SkillGroup>()
  const file = (title: string, items: string[], facts: string[]) => {
    const group = filed.get(title) ?? { group: title, items: [], facts: [] }
    for (const item of items)
      if (!group.items.some((one) => one.toLowerCase() === item.toLowerCase()))
        group.items.push(item)
    group.facts = [...new Set([...group.facts, ...facts])]
    filed.set(title, group)
  }
  const named = (group: SkillGroup) =>
    own.find((entry) => groupKey(entry.title) === groupKey(group.group))?.title
  for (const group of written) {
    const title = named(group)
    if (title) file(title, group.items, group.facts)
  }
  for (const group of written) {
    if (named(group)) continue
    for (const item of group.items) {
      const category = categoryOf(item)
      const shared = (title: string) =>
        (categories.get(title) ?? []).filter((one) => one === category).length
      const closest = own
        .map((entry) => entry.title)
        .reduce((best, title) => (shared(title) > shared(best) ? title : best))
      if (category && shared(closest)) file(closest, [item], group.facts)
      else unplaced.push(`${group.group}: ${item}`)
    }
  }
  return { groups: [...filed.values()], unplaced }
}

const entryKey = (name: string) =>
  name
    .toLowerCase()
    .replace(/[–—]/g, "-")
    .replace(/\s+/g, " ")
    .replace(/[\s.]+$/, "")
    .trim()

const asWritten = (fact: Fact): Line => ({
  text: fact.text,
  evidence: [{ factId: fact.id, text: fact.text, source: fact.source }],
})

const statesHeader = (entry: Entry, fact: Fact) =>
  entry.kind === "role" &&
  fact.text.toLowerCase().includes(entry.title.toLowerCase()) &&
  [entry.starts, entry.ends].some((date) => {
    const year = date.match(/\d{4}/)?.[0]
    return year !== undefined && fact.text.includes(year)
  })

const ownLines = (entry: Entry) => entry.facts.filter((fact) => !statesHeader(entry, fact))

const drawnAs = (entry: Entry) => (drawn: DocumentEntry) =>
  drawn.title === entry.title &&
  drawn.organisation === entry.organisation &&
  drawn.starts === entry.starts

function atLeastTheBase(
  document: WrittenDocument,
  base: Entry[],
  projects: Entry[],
  limit: (typeof limits)[keyof typeof limits],
): WrittenDocument {
  const of = (kind: Entry["kind"]) => base.filter((entry) => entry.kind === kind)
  const found = (kind: Section["kind"]) => document.sections.find((one) => one.kind === kind)
  const filled = (entry: Entry, drawn?: DocumentEntry): DocumentEntry => {
    const lines = drawn?.lines ?? []
    const used = new Set(lines.flatMap((line) => line.evidence.map((one) => one.factId)))
    const wanted = Math.min(limit.lines, ownLines(entry).length) - lines.length
    const more = ownLines(entry)
      .filter((fact) => !used.has(fact.id))
      .slice(0, Math.max(wanted, 0))
    return {
      title: entry.title,
      organisation: entry.organisation,
      place: entry.place,
      starts: entry.starts,
      ends: entry.ends,
      link: entry.link,
      ...drawn,
      lines: [...lines, ...more.map(asWritten)],
    }
  }
  const drawnEntries = (kind: Section["kind"]) => found(kind)?.entries ?? []
  const roles = of("role").map((entry) => filled(entry, drawnEntries("roles").find(drawnAs(entry))))
  const shownProjects = projects.filter((entry) => drawnEntries("projects").some(drawnAs(entry)))
  const extraProjects = projects
    .filter((entry) => !shownProjects.includes(entry) && ownLines(entry).length)
    .slice(0, Math.max(limit.fewestProjects - shownProjects.length, 0))
  const projectEntries = projects
    .filter((entry) => shownProjects.includes(entry) || extraProjects.includes(entry))
    .map((entry) => filled(entry, drawnEntries("projects").find(drawnAs(entry))))
  const skillLines = found("skills")?.lines ?? []
  const skills = [
    ...skillLines,
    ...of("skills")
      .filter((group) => !skillLines.some((line) => line.text.startsWith(`${group.title}:`)))
      .flatMap((group) => group.facts.map(asWritten)),
  ]
  const summary = found("summary")?.lines.length
    ? found("summary")!.lines
    : of("summary")
        .flatMap((entry) => entry.facts)
        .slice(0, 2)
        .map(asWritten)
  const filledSection = (section: Drawn): Section[] => {
    const heading = headings[section]
    const lines = section === "summary" ? summary : section === "skills" ? skills : []
    const entries =
      section === "roles" ? roles : section === "projects" ? projectEntries : drawnEntries(section)
    return lines.length || entries.length ? [{ heading, kind: section, lines, entries }] : []
  }
  return { sections: sectionOrder(base).flatMap(filledSection) }
}

function rankProjects(projects: Entry[], close: Fact[]) {
  const score = (project: Entry) =>
    close.reduce((sum, fact, at) => sum + (fact.entryId === project.id ? 1 / (at + 1) : 0), 0)
  return projects
    .map((project) => ({ project, score: score(project) }))
    .sort((a, b) => b.score - a.score || a.project.position - b.project.position)
    .map(({ project }) => project)
}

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
    schema: cutFor([...entryLabels.keys()]),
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

  const dropped: RemovedLine[] = []
  const grounded = written.skills.map((group) => {
    const support = group.facts.flatMap((name) => facts.get(name)?.text ?? [])
    const items = group.items
      .map((item) => item.trim())
      .filter((item) => {
        const missing = item ? ungrounded(`Uses ${item}.`, support) : []
        if (missing.length)
          dropped.push({
            text: `${group.group.trim()}: ${item}`,
            reason: `It states ${missing.join(", ")}, which the facts it cites do not.`,
          })
        return item && !missing.length
      })
    return { ...group, group: group.group.trim(), items }
  })
  const { groups, unplaced } = intoOwnGroups(grounded, of("skills"))
  for (const text of unplaced)
    dropped.push({ text, reason: "None of the resume's own skill groups holds a skill like it." })
  const ownGroups = of("skills").length > 0
  const skillLines = groups.flatMap((group) =>
    group.items.length && group.group
      ? [
          {
            text: `${group.group}: ${group.items.join(", ")}`,
            facts: group.facts,
            ...(ownGroups || namesOnlyAKind(group.group) ? { quietLabel: group.group } : {}),
          },
        ]
      : [],
  )
  const named = new Map<string, Entry>()
  for (const [name, entry] of entryLabels) {
    const dates = datesOf(entry).replace(" – ", " to ")
    for (const one of [name, nameOf(entry), `${nameOf(entry)}, ${dates}`, entry.title])
      if (!named.has(entryKey(one))) named.set(entryKey(one), entry)
  }
  const entryOf = (written: string) =>
    named.get(entryKey(written.trim().match(/^E\d+\b/)?.[0] ?? written))
  const linesFor = new Map<string, (typeof written.entries)[number]["lines"]>()
  for (const { entry: under, lines } of written.entries) {
    const found = entryOf(under)
    const kept = found ? (linesFor.get(found.id) ?? []) : []
    const room = found ? Math.max(limits[kind].lines - kept.length, 0) : 0
    if (found) linesFor.set(found.id, [...kept, ...lines.slice(0, room)])
    for (const line of lines.slice(room))
      dropped.push({
        text: line.text,
        reason: found
          ? `Only ${limits[kind].lines} lines are kept under one entry.`
          : `Couldn't tell which entry this line belongs to: it was written under "${under}".`,
      })
  }
  const unknown = written.entries.filter(({ entry }) => !entryOf(entry))
  if (unknown.length)
    console.warn(
      `The ${kind} writer named entries that are not offered: ${JSON.stringify(unknown.map(({ entry }) => entry))} of ${JSON.stringify([...entryLabels.keys()])}`,
    )
  const withLines = projects.filter((project) => linesFor.has(project.id))
  const chosen = withLines.slice(0, limits[kind].projects)
  for (const project of withLines.slice(limits[kind].projects))
    for (const line of linesFor.get(project.id) ?? [])
      dropped.push({
        text: line.text,
        reason: `Only the ${limits[kind].projects} projects that fit the job best are shown.`,
      })
  for (const education of of("education"))
    for (const line of linesFor.get(education.id) ?? [])
      dropped.push({
        text: line.text,
        reason: "Education shows its school, degree and dates only.",
      })
  const shown = (entry: Entry) =>
    entry.kind === "role" || entry.kind === "education" || chosen.includes(entry)

  const sections = sectionOrder(base).flatMap((section): PlacedDraft["sections"] => {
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
        lines: section === "education" ? [] : (linesFor.get(entry.id) ?? []),
      }))
    return entries.length ? [{ heading, kind: section, lines: [], entries }] : []
  })
  const names = new Map(base.map((entry) => [entry.id, nameOf(entry)]))
  const checked = await checkClaims({ sections }, facts, context, {
    job: posting,
    entries: names,
  })
  return {
    document: atLeastTheBase(checked.document, base, projects, limits[kind]),
    removed: [...dropped, ...checked.removed],
  }
}

export async function writeDocument(
  kind: DocumentKind,
  posting: Posting,
  context: SkillContext,
  given?: { base: Entry[]; close: Fact[] },
) {
  const { base, close } = given ?? {
    base: await readBase(),
    close: await route(`${posting.title}\n${posting.description}`, { limit: closestFactsOffered }),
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
    job: posting,
  })
}

const names: Record<DocumentKind, "build_resume" | "build_cv" | "write_cover_letter"> = {
  resume: "build_resume",
  cv: "build_cv",
  cover_letter: "write_cover_letter",
}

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
    cost: {
      typical: { mid: typical[kind] },
      free: async ({ jobId, again }) => !again && (await currentDocument(jobId, kind)) !== null,
    },
    run: async ({ jobId, again }, context): Promise<z.infer<typeof documentResult>> => {
      const job = await jobWithPosting(jobId)

      const { id, title, company } = job
      const stored = again ? null : await currentDocument(job.id, kind)
      if (stored) return { kind: names[kind], jobId: id, title, company, ...stored }

      const written = await writeDocument(kind, job, context)
      const { removed } = written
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
