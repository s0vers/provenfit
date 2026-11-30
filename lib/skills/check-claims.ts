import { z } from "zod"

import { generate } from "@/lib/ai/generate"
import { ungrounded } from "@/lib/ai/grounding"
import {
  datesOf,
  type DocumentEntry,
  type Line,
  type RemovedLine,
  type Section,
  type WrittenDocument,
} from "@/lib/applications/document"
import type { Fact } from "@/lib/knowledge/retrieve"

import type { SkillContext } from "./define"

export const draft = z.object({
  sections: z.array(
    z.object({
      heading: z.string(),
      lines: z.array(z.object({ text: z.string().min(1), facts: z.array(z.string()) })),
    }),
  ),
})
type DraftLine = z.infer<typeof draft>["sections"][number]["lines"][number]
type PlacedLine = DraftLine & { quietLabel?: string }

export type PlacedDraft = {
  sections: (Omit<Section, "lines" | "entries"> & {
    lines: PlacedLine[]
    question?: string
    entries: (Omit<DocumentEntry, "lines"> & { id: string; lines: DraftLine[] })[]
  })[]
}

export const placed = (written: z.infer<typeof draft>): PlacedDraft => ({
  sections: written.sections.map((section) => ({ ...section, kind: "plain", entries: [] })),
})

const system = `You check a document written about a job candidate, one line at a time.

The facts are listed once, at the top, each with a label. Each line names the labels it cites, and a line listed
under a role or project says so. Decide:
- "supported": everything the line says about the candidate is stated in its cited facts. Rewording, reordering
  and emphasis are fine.
- "unsupported": the line says something its cited facts do not state: a number, a tool, an employer, a title, a
  length of time, an outcome, or a stronger claim than the fact makes. A line that cites no facts and still says
  something about the candidate is unsupported. So is a line that describes work done somewhere other than where
  it is listed. A line listed under a role or project need not state that entry's title, employer, place or
  dates: they are printed from the resume, and a fact about the work there supports the line.
- "no_claim": the line says nothing about the candidate, such as a greeting, a sign-off, a sentence about the
  company taken from its posting, or one that only names the job applied for.
A line of skills reads "Label: skill, skill", and each skill must be stated by a cited fact. A label the line says
claims nothing, a group from the candidate's resume or a kind of skill, is not checked; any other label is checked
like the rest of the line. A line given with the question it answers must answer that question: a line that is true but answers
something else, or that read as the answer suggests what no fact states, is unsupported.

When unsure between supported and unsupported, answer unsupported. Give "reason" as one short sentence.`

const verdicts = z.object({
  verdicts: z.array(
    z.object({
      line: z.number().int(),
      verdict: z.enum(["supported", "unsupported", "no_claim"]),
      reason: z.string(),
    }),
  ),
})

type Job = { title: string; company: string }

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

const wholeWord = (text: string) =>
  new RegExp(`(?<![\\p{L}\\p{N}])${escaped(text)}(?![\\p{L}\\p{N}])`, "giu")

const applyingFor =
  /\b(?:apply|applying|applied|application|candidacy|interest in|interested in|excited about|join|joining)\b/i

const heldIt = /\b(?:held|hold|holding|served|serving|worked|working|was|were|been|am|as an?)\b/i

function withoutJob(text: string, job?: Job) {
  const title = job?.title.trim()
  const company = job?.company.trim()
  const named = title
    ? text.replace(wholeWord(title), (found: string, at: number) => {
        const before = text.slice(0, at).split(/[.!?]/).at(-1) ?? ""
        const after = text.slice(at + found.length)
        const asTheJob = /^\s+(?:role|position|job|opening|vacancy)\b/i.test(after)
        const offered = asTheJob || /\byour\s+$/i.test(before)
        return applyingFor.test(before) || (offered && !heldIt.test(before)) ? " " : found
      })
    : text
  return company ? named.replace(wholeWord(company), " ") : named
}

const nameOf = (entry: { title: string; organisation: string }, kind: Section["kind"]) =>
  kind === "roles" && entry.organisation ? `${entry.title} at ${entry.organisation}` : entry.title

export async function checkClaims(
  written: PlacedDraft,
  facts: Map<string, Fact>,
  context: SkillContext,
  { job, entries = new Map<string, string>() }: { job?: Job; entries?: Map<string, string> } = {},
): Promise<{ document: WrittenDocument; removed: RemovedLine[] }> {
  const cited = (labels: string[]) => labels.flatMap((label) => facts.get(label) ?? [])
  const removed: RemovedLine[] = []

  const toCheck: { line: PlacedLine; under?: string; question?: string }[] = []
  const misplaced = new Set<DraftLine>()
  const skillLines = new Set<DraftLine>()
  for (const section of written.sections) {
    for (const line of section.lines) toCheck.push({ line, question: section.question })
    if (section.kind === "skills") for (const line of section.lines) skillLines.add(line)
    for (const entry of section.entries) {
      const here = nameOf(entry, section.kind)
      for (const line of entry.lines) {
        const elsewhere = cited(line.facts).find((fact) => fact.entryId !== entry.id)
        if (!elsewhere) {
          const dates = datesOf(entry).replace(" – ", " to ")
          toCheck.push({ line, under: [here, dates].filter(Boolean).join(", ") })
          continue
        }
        const about = elsewhere.entryId && entries.get(elsewhere.entryId)
        removed.push({
          text: line.text,
          reason: about
            ? `It rests on a fact about ${about}, not ${here}.`
            : `It rests on a fact that belongs to no role or project, not ${here}.`,
        })
        misplaced.add(line)
      }
    }
  }

  const known = (labels: string[]) => [...new Set(labels.filter((label) => facts.has(label)))]
  const listed = [...new Set(toCheck.flatMap(({ line }) => known(line.facts)))].map(
    (label) => `${label}: ${facts.get(label)!.text}`,
  )
  const listing = toCheck.map(({ line, under, question }, index) =>
    [
      `Line ${index + 1}: ${line.text}`,
      ...(under ? [`  under: ${under}`] : []),
      ...(question ? [`  answers: ${question}`] : []),
      ...(line.quietLabel ? [`  its label claims nothing`] : []),
      known(line.facts).length ? `  cites: ${known(line.facts).join(", ")}` : "  cites nothing",
    ].join("\n"),
  )
  const checked = toCheck.length
    ? await generate({
        name: "check-claims",
        tier: "mid",
        schema: verdicts,
        system,
        prompt: [
          job ? `The job applied for: ${job.title} at ${job.company}` : "",
          listed.length ? `Facts:\n${listed.join("\n")}` : "",
          ...listing,
        ]
          .filter(Boolean)
          .join("\n\n"),
        timeoutMs: 90_000,
        ...context,
      })
    : { verdicts: [] }
  const numbered = new Map(toCheck.map(({ line }, index) => [line, index + 1]))

  const keep = (one: PlacedLine): Line[] => {
    if (misplaced.has(one)) return []
    const verdict = checked.verdicts.find((found) => found.line === numbered.get(one))
    const support = cited(one.facts)
    const claimed = withoutJob(
      one.quietLabel
        ? one.text.replace(`${one.quietLabel}:`, "")
        : skillLines.has(one)
          ? `Uses ${one.text}`
          : one.text,
      job,
    )
    const named = verdict?.verdict === "no_claim" ? ungrounded(claimed, []) : []
    if (verdict?.verdict === "no_claim" && !named.length) return [{ text: one.text, evidence: [] }]
    const added = named.length
      ? named
      : verdict?.verdict === "supported" && support.length
        ? ungrounded(
            claimed,
            support.map((fact) => fact.text),
          )
        : []
    if (verdict?.verdict === "supported" && support.length && !added.length)
      return [
        {
          text: one.text,
          evidence: support.map((fact) => ({
            factId: fact.id,
            text: fact.text,
            source: fact.source,
          })),
        },
      ]
    removed.push({
      text: one.text,
      reason: !verdict
        ? "It was not checked."
        : added.length
          ? `It states ${added.join(", ")}, which the facts it cites do not.`
          : verdict.verdict === "supported"
            ? "It cites no fact."
            : verdict.reason,
    })
    return []
  }

  const sections = written.sections.map((section) => ({
    heading: section.heading,
    kind: section.kind,
    lines: section.lines.flatMap(keep),
    entries: section.entries.map((entry) => ({
      title: entry.title,
      organisation: entry.organisation,
      place: entry.place,
      starts: entry.starts,
      ends: entry.ends,
      link: entry.link,
      lines: entry.lines.flatMap(keep),
    })),
  }))
  return {
    document: {
      sections: sections.filter((section) => section.lines.length || section.entries.length),
    },
    removed,
  }
}
