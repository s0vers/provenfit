import "server-only"

import { createHash } from "node:crypto"

import { z } from "zod"

import {
  eitherOr,
  DENIAL,
  haystack,
  isScreenable,
  mentions,
  normalize,
  workPlace,
} from "@/lib/ats-keywords"
import { query } from "@/lib/db"
import type {
  AtsKeyword,
  ChunkKind,
  JobPosting,
  KnowledgeBase,
} from "@/lib/domain"
import { chunkTag } from "@/lib/knowledge"
import { generateJson } from "@/lib/llm"
import { postingKeywords } from "@/lib/requirements"

/** Keywords per posting, read with its requirements and cached on the posting row. */
export const atsKeywordsFor = async (
  job: JobPosting,
  traceId?: string
): Promise<AtsKeyword[]> =>
  eitherOr((await postingKeywords(job, traceId)).filter(isScreenable))

const SupportSchema = z.object({
  keywords: z.array(
    z.object({
      term: z.string().describe("The keyword exactly as listed"),
      evidence: z
        .string()
        .describe(
          "Id of the chunk that shows the candidate has it, or an empty string if none does"
        ),
    })
  ),
})

const SUPPORT_SYSTEM = `You decide which posting keywords a candidate's career facts show, when the facts name the work in other words.
A keyword is shown only when one chunk states it or plainly shows the work it names: Jest or Vitest is unit testing, a GitHub Actions pipeline is CI/CD. Name that chunk; when several show it, name a role or project chunk over a skills list.
A related tool is not the keyword: React is not Angular, and PostgreSQL is not Oracle. A job title, seniority, or years of experience shows no particular skill. When in doubt, give an empty string.`

/**
 * The fact that shows each keyword the profile names in other words, such as Redux Toolkit for state management.
 * A word match cannot see these, so a model reads the facts. Whether they show a term does not depend on the
 * posting, so each answer is stored by normalized term and a hash of the facts and instructions the model read,
 * and a posting asks only about terms with no answer yet. The quote goes along as context but is not part of the
 * key: a term is a literal resume word, and the score matches it the same way whatever the quote says. A check
 * that fails stores nothing and supports nothing, as does a cited id that is not an evidence fact.
 */
export async function supportFor(
  kb: KnowledgeBase,
  keywords: AtsKeyword[],
  runId?: string
): Promise<Map<string, string>> {
  if (!keywords.length) return new Map()
  const evidence = kb.chunks.filter((c) => !NOT_EVIDENCE.includes(c.kind))
  // The facts come first and in the store's fixed order, so they are the same for every posting and stay cached.
  const context = `FACTS\n${evidence.map(chunkTag).join("\n")}`
  const facts = createHash("sha256")
    .update(`${SUPPORT_SYSTEM}\n${context}`)
    .digest("hex")
    .slice(0, 32)
  const known = new Set(evidence.map((c) => c.id))
  const key = (term: string) => normalize(term).trim()
  const answers = new Map(
    (
      await query<{ term: string; evidence: string }>(
        "select term, evidence from ats_support where facts_hash = $1 and term = any($2)",
        [facts, keywords.map((k) => key(k.term))]
      ).catch((error: Error) => {
        console.warn(`Stored keyword support unread: ${error.message}`)
        return []
      })
    ).map((r) => [r.term, r.evidence])
  )
  const unasked = [
    ...new Map(
      keywords
        .filter((k) => !answers.has(key(k.term)))
        .map((k) => [key(k.term), k])
    ).values(),
  ]
  if (unasked.length) {
    const asked = new Set(unasked.map((k) => key(k.term)))
    const fresh = await generateJson(SupportSchema, {
      purpose: "support-ats-keywords",
      runId,
      context,
      system: SUPPORT_SYSTEM,
      parts: [
        {
          type: "text",
          text: `KEYWORDS\n${unasked.map((k) => `- ${k.term} (posting: "${k.quote}")`).join("\n")}`,
        },
      ],
    }).then(
      ({ value }) =>
        new Map(
          value.keywords
            .filter((k) => asked.has(key(k.term)))
            .map((k) => [key(k.term), k.evidence])
        ),
      (error: Error) => {
        console.warn(`Keyword support check skipped: ${error.message}`)
        return new Map<string, string>()
      }
    )
    // A term the answer left out is not stored, so the next posting asks again.
    if (fresh.size)
      await query(
        "insert into ats_support (facts_hash, term, evidence) select $1, * from unnest($2::text[], $3::text[]) on conflict do nothing",
        [facts, [...fresh.keys()], [...fresh.values()]]
      ).catch((error: Error) =>
        console.warn(`Keyword support not stored: ${error.message}`)
      )
    for (const [term, id] of fresh) answers.set(term, id)
  }
  return new Map(
    keywords.flatMap((k) => {
      const id = answers.get(key(k.term))
      return id && known.has(id) ? [[k.term, id] as const] : []
    })
  )
}

const NOT_EVIDENCE: ChunkKind[] = ["guidance", "history", "preferences"]

// Only career facts can back a keyword, as in the claim check: search rules and past applications are not
// skills. A sentence that names a skill to deny it ("has never used Python") is a gap, not support.
export function careerFacts(kb: KnowledgeBase) {
  const facts = kb.chunks
    .filter((c) => !NOT_EVIDENCE.includes(c.kind))
    .map((c) => ({
      id: c.id,
      text: haystack(
        `${c.title}\n${c.text}`
          .split(/(?<=[.!?;])\s+|\n/)
          .filter((sentence) => !DENIAL.test(sentence))
          .join("\n")
      ),
    }))
  const profileText = haystack(
    [
      ...facts.map((f) => f.text.raw),
      ...kb.profile.skills.flatMap((g) => g.items),
    ].join("\n")
  )
  return { facts, profileText }
}

export type KeywordPlan = {
  keywords: AtsKeyword[]
  /** supportFor's answers for every keyword the score could ask about, so scoring needs no call of its own. */
  support: Map<string, string>
  /** Each keyword, the work fact that shows it if one does, and whether the profile shows it anywhere. */
  shown: { keyword: AtsKeyword; work?: string; inProfile: boolean }[]
}

/**
 * The posting's keywords and what in the profile shows each, found before the writer drafts. A role or project
 * fact that names a keyword shows it; one the profile names only in other words, or a must-have no work fact
 * names, goes to supportFor, the same terms the score would ask about whatever the draft says.
 */
export async function keywordPlan(
  kb: KnowledgeBase,
  job: JobPosting,
  runId?: string
): Promise<KeywordPlan> {
  const keywords = await atsKeywordsFor(job, runId)
  const { facts, profileText } = careerFacts(kb)
  const placeable = (id?: string) => !!id && workPlace(kb, id) !== undefined
  const namedInWork = (k: AtsKeyword) =>
    facts.find((f) => placeable(f.id) && mentions(f.text, k))?.id
  const support = await supportFor(
    kb,
    keywords.filter(
      (k) =>
        !mentions(profileText, k) ||
        (k.importance === "must" && !namedInWork(k))
    ),
    runId
  )
  return {
    keywords,
    support,
    shown: keywords.map((k) => {
      const supported = support.get(k.term)
      const work =
        namedInWork(k) ?? (placeable(supported) ? supported : undefined)
      return {
        keyword: k,
        ...(work && { work }),
        inProfile: mentions(profileText, k) || !!supported,
      }
    }),
  }
}
