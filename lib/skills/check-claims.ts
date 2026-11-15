import { z } from "zod"

import { generate } from "@/lib/ai/generate"
import { ungrounded } from "@/lib/ai/grounding"
import type { RemovedLine, WrittenDocument } from "@/lib/applications/document"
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
type Draft = z.infer<typeof draft>

const system = `You check a document written about a job candidate, one line at a time.

Each line is followed by the facts it cites. Decide:
- "supported": everything the line says about the candidate is stated in its cited facts. Rewording, reordering
  and emphasis are fine.
- "unsupported": the line says something its cited facts do not state: a number, a tool, an employer, a title, a
  length of time, an outcome, or a stronger claim than the fact makes. A line that cites no facts and still says
  something about the candidate is unsupported.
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

/**
 * The honesty line. Every line of a draft is checked against the facts it cites, by a second model call that did
 * not write it. A line stays only when it is supported by a fact it cited, or claims nothing. Anything else is
 * removed and returned with the reason, so the user can supply the missing fact.
 *
 * A line the checker passed is then read once more without a model: every number and name in it must appear in
 * the facts it cites, or in `alsoKnown`, which is the little a writer may name without a fact. A checker can be
 * talked round by a fluent line; a missing number cannot.
 */
export async function checkClaims(
  written: Draft,
  facts: Map<string, Fact>,
  context: SkillContext,
  alsoKnown = "",
): Promise<{ document: WrittenDocument; removed: RemovedLine[] }> {
  const lines = written.sections.flatMap((section) => section.lines)
  if (!lines.length) return { document: { sections: [] }, removed: [] }
  const cited = (labels: string[]) => labels.flatMap((label) => facts.get(label) ?? [])

  const listing = lines.map((one, index) => {
    const support = cited(one.facts)
    return `Line ${index + 1}: ${one.text}\n${
      support.map((fact) => `  cites: ${fact.text}`).join("\n") || "  cites nothing"
    }`
  })
  const checked = await generate({
    name: "check-claims",
    tier: "mid",
    schema: verdicts,
    system,
    prompt: listing.join("\n\n"),
    timeoutMs: 90_000,
    ...context,
  })

  const removed: RemovedLine[] = []
  let number = 0
  const sections = written.sections.map((section) => ({
    heading: section.heading,
    lines: section.lines.flatMap((one) => {
      const lineNumber = ++number
      const verdict = checked.verdicts.find((found) => found.line === lineNumber)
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
    }),
  }))
  const kept = sections
    .filter((section) => section.lines.length)
    .map((section) => ({ ...section, kind: "plain" as const, entries: [] }))
  return { document: { sections: kept }, removed }
}
