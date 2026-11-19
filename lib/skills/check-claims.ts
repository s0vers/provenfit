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

/** A document as a writer returns it: each line cites facts by the short labels it was given. */
export const draft = z.object({
  sections: z.array(
    z.object({
      heading: z.string(),
      lines: z.array(z.object({ text: z.string().min(1), facts: z.array(z.string()) })),
    }),
  ),
})
type DraftLine = z.infer<typeof draft>["sections"][number]["lines"][number]

/**
 * A draft placed in the user's background: each section's own lines, and the lines a writer put under each of
 * the user's entries, whose header is copied from the entry. `id` is the entry's, which says which facts a line
 * under it may rest on.
 */
export type PlacedDraft = {
  sections: (Omit<Section, "lines" | "entries"> & {
    lines: DraftLine[]
    entries: (Omit<DocumentEntry, "lines"> & { id: string; lines: DraftLine[] })[]
  })[]
}

/** A plain draft, such as a cover letter's, as sections with no entries. */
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
  it is listed.
- "no_claim": the line says nothing about the candidate, such as a greeting, a sign-off, or a sentence about the
  company taken from its posting.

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

/** What an entry is called in a reason: "Full-Stack Developer at Brightline Labs", or a project's name. */
const nameOf = (entry: { title: string; organisation: string }, kind: Section["kind"]) =>
  kind === "roles" && entry.organisation ? `${entry.title} at ${entry.organisation}` : entry.title

/**
 * The honesty line. Every line of a draft is checked against the facts it cites, by a second model call that did
 * not write it. A line stays only when it is supported by a fact it cited, or claims nothing. Anything else is
 * removed and returned with the reason, so the user can supply the missing fact.
 *
 * Before any model is asked, a line under one of the user's roles or projects may rest only on facts that belong
 * to it: a project's bullet filed under a job is removed, however true. `entries` names each entry for that
 * reason. A line the checker passed is then read once more without a model: every number and name in it must
 * appear in the facts it cites, or in `alsoKnown`, the little a writer may name without a fact. A checker can be
 * talked round by a fluent line; a missing number cannot.
 */
export async function checkClaims(
  written: PlacedDraft,
  facts: Map<string, Fact>,
  context: SkillContext,
  { alsoKnown = "", entries = new Map<string, string>() } = {},
): Promise<{ document: WrittenDocument; removed: RemovedLine[] }> {
  const cited = (labels: string[]) => labels.flatMap((label) => facts.get(label) ?? [])
  const removed: RemovedLine[] = []

  // Each line with where it sits, and the lines the role rule takes out before the checker sees them.
  const toCheck: { line: DraftLine; under?: string }[] = []
  const misplaced = new Set<DraftLine>()
  for (const section of written.sections) {
    for (const line of section.lines) toCheck.push({ line })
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

  // A fact several lines cite is listed once, and each line names the labels it cites.
  const known = (labels: string[]) => [...new Set(labels.filter((label) => facts.has(label)))]
  const listed = [...new Set(toCheck.flatMap(({ line }) => known(line.facts)))].map(
    (label) => `${label}: ${facts.get(label)!.text}`,
  )
  const listing = toCheck.map(({ line, under }, index) =>
    [
      `Line ${index + 1}: ${line.text}`,
      ...(under ? [`  under: ${under}`] : []),
      known(line.facts).length ? `  cites: ${known(line.facts).join(", ")}` : "  cites nothing",
    ].join("\n"),
  )
  const checked = toCheck.length
    ? await generate({
        name: "check-claims",
        tier: "mid",
        schema: verdicts,
        system,
        prompt: [listed.length ? `Facts:\n${listed.join("\n")}` : "", ...listing]
          .filter(Boolean)
          .join("\n\n"),
        timeoutMs: 90_000,
        ...context,
      })
    : { verdicts: [] }
  const numbered = new Map(toCheck.map(({ line }, index) => [line, index + 1]))

  const keep = (one: DraftLine): Line[] => {
    if (misplaced.has(one)) return []
    const verdict = checked.verdicts.find((found) => found.line === numbered.get(one))
    const support = cited(one.facts)
    if (verdict?.verdict === "no_claim") return [{ text: one.text, evidence: [] }]
    const added =
      verdict?.verdict === "supported" && support.length
        ? ungrounded(one.text, [...support.map((fact) => fact.text), alsoKnown])
        : []
    // Supported needs a real fact behind it, whatever the checker said.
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
    // A role keeps its header with no lines: it is shown whether or not a bullet survives.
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
