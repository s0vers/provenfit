import "server-only"

import { z } from "zod"

import type { ClaimCheck, GeneratedDocs, KnowledgeBase } from "@/lib/domain"
import { generateJson } from "@/lib/llm"

const ClaimsSchema = z.object({
  claims: z.array(
    z.object({
      location: z
        .string()
        .describe(
          "The label of the passage the claim is in, such as P2 or B0.1"
        ),
      claim: z
        .string()
        .describe(
          "One factual claim about the candidate, quoted exactly from the passage"
        ),
      evidence: z
        .string()
        .describe(
          "Id of the resume chunk that supports it, or an empty string if none does"
        ),
      verdict: z.enum(["supported", "unsupported"]),
      reason: z
        .string()
        .describe(
          "For unsupported claims: what the resume says instead, or that it is silent; under 25 words"
        ),
    })
  ),
})

const SYSTEM = `You fact-check application documents against the candidate's resume, which is the only source of truth.
Split every passage into its factual claims about the candidate: each activity, responsibility, scope, frequency, skill, metric, and outcome. Judge each one separately, and list every claim, not only the problems.
A claim is supported only when a resume chunk states it or plainly implies it; name that chunk. It is unsupported when it adds anything the resume does not contain, even if it sounds plausible for the role. Words like "routinely", "independently", "led", or "owned" are claims too and need support.
Skip statements about the employer, the role, or the candidate's interest in it. Refer to the person only as "the resume" or "the candidate", never with a pronoun.`

/** The prose a reader would hold the candidate to: letter paragraphs, the summary, and rewritten bullets. */
export function claimPassages(docs: GeneratedDocs, kb: KnowledgeBase) {
  const passages = docs.coverLetter.paragraphs.map((p, i) => ({
    location: `P${i + 1}`,
    text: p.text,
  }))
  passages.push({ location: "S", text: docs.resume.summary })
  for (const role of docs.resume.experience) {
    const original = new Set(
      kb.profile.experience[role.experienceIndex]?.bullets ?? []
    )
    role.bullets.forEach((b, i) => {
      if (!original.has(b.text))
        passages.push({
          location: `B${role.experienceIndex}.${i}`,
          text: b.text,
        })
    })
  }
  return passages
}

const escape = (word: string) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/** Resume passages written about the candidate rather than as them, which no model verdict is needed to spot. */
function voiceSlips(
  docs: GeneratedDocs,
  kb: KnowledgeBase
): ClaimCheck["unsupported"] {
  // Name words match only capitalized, so "Will Grant" does not flag "who will own". Pronouns match in lower or
  // title case only, so the acronym HIS is not "his". Unicode edges let "José" match where \b would not.
  const names = kb.profile.name
    .split(/\s+/)
    .filter((w) => w.length > 2)
    .map(escape)
  const pronouns = ["he", "him", "his", "she", "her", "hers"].flatMap((p) => [
    p,
    p[0].toUpperCase() + p.slice(1),
  ])
  const third = new RegExp(
    `(?<![\\p{L}\\p{N}])(${[...pronouns, ...names].join("|")})(?![\\p{L}\\p{N}])`,
    "u"
  )
  return claimPassages(docs, kb)
    .filter((p) => !p.location.startsWith("P"))
    .flatMap((p) => {
      const match = p.text.match(third)
      return match
        ? [
            {
              location: p.location,
              claim: match[0],
              reason:
                "Written in the third person. A resume uses implied first person, with no pronouns or name.",
            },
          ]
        : []
    })
}

/**
 * Faithfulness check: every passage is compared with the whole resume, not only the chunks the writer was
 * shown, so a claim the resume supports elsewhere is not flagged.
 */
export async function checkClaims(
  kb: KnowledgeBase,
  docs: GeneratedDocs,
  runId?: string
): Promise<ClaimCheck> {
  // Only confirmed career facts count as support; search rules, past applications, and guesses do not.
  const resume = kb.chunks
    .filter(
      (c) =>
        c.status === "confirmed" &&
        c.kind !== "guidance" &&
        c.kind !== "history"
    )
    .map((c) => `<chunk id="${c.id}">\n${c.header}\n${c.text}\n</chunk>`)
    .join("\n")
  const passages = claimPassages(docs, kb)
    .map((p) => `[${p.location}] ${p.text}`)
    .join("\n\n")
  const { value, model } = await generateJson(ClaimsSchema, {
    purpose: "check-claims",
    runId,
    system: SYSTEM,
    parts: [
      {
        type: "text",
        text: `RESUME\n${resume}\n\nPASSAGES TO CHECK\n${passages}`,
      },
    ],
  })
  const known = new Set(kb.chunks.map((c) => c.id))
  return {
    checkedAt: new Date().toISOString(),
    model,
    // A "supported" verdict that names no real chunk is not support.
    unsupported: [
      ...value.claims
        .filter((c) => c.verdict === "unsupported" || !known.has(c.evidence))
        .map(({ location, claim, reason }) => ({
          location,
          claim,
          reason: reason || "No resume chunk supports this.",
        })),
      ...voiceSlips(docs, kb),
    ],
  }
}
