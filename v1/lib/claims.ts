import "server-only"

import { createHash } from "node:crypto"

import { z } from "zod"

import { query } from "@/lib/db"
import type { ClaimCheck, GeneratedDocs, KnowledgeBase } from "@/lib/domain"
import { generateJson } from "@/lib/llm"
import {
  claimPassages,
  confidentialSlips,
  droppedNumbers,
  voiceSlips,
} from "@/lib/passages"

// Every claim is listed, but only the problems are written out in words: most claims pass, and quoting each one
// was most of the check's output.
const ClaimsSchema = z.object({
  passages: z.array(
    z.object({
      location: z.string().describe("The passage's label, such as P2 or B0.1"),
      evidence: z
        .array(z.string())
        .describe(
          "One entry per factual claim in the passage, in order: the id of the resume chunk that supports it, or an empty string if none does"
        ),
    })
  ),
  unsupported: z
    .array(
      z.object({
        location: z.string(),
        kind: z
          .enum(["adds", "lacks"])
          .describe(
            '"lacks" when the claim says the candidate has not done or does not have something; otherwise "adds"'
          ),
        claim: z
          .string()
          .describe("The unsupported claim, quoted exactly from the passage"),
        reason: z
          .string()
          .describe(
            "What the resume says instead, or that it is silent; under 25 words"
          ),
      })
    )
    .describe("Each claim given empty evidence"),
})

// The last line keeps a verdict a property of the passage alone, which is what lets it be stored and reused.
const SYSTEM = `You fact-check application documents against the candidate's resume, which is the only source of truth.
Split every passage into its factual claims about the candidate: each activity, responsibility, scope, frequency, skill, metric, and outcome. Judge each one separately, and list every claim, not only the problems.
A claim is supported only when a resume chunk states it or plainly implies it; name that chunk. It is unsupported when it adds anything the resume does not contain, even if it sounds plausible for the role. Words like "routinely", "independently", "led", or "owned" are claims too and need support.
Skip statements about the employer, the role, or the candidate's interest in it. Refer to the person only as "the resume" or "the candidate", never with a pronoun.
List each passage's claims as its evidence: the supporting chunk's id, or an empty string for an unsupported claim. Quote only the unsupported claims, each with its reason.
Judge each passage on its own: another passage neither supports it nor explains what it refers to.`

/** Only confirmed career facts count as support; search rules, past applications, and guesses do not. */
const facts = (kb: KnowledgeBase) =>
  kb.chunks.filter(
    (c) =>
      c.status === "confirmed" && c.kind !== "guidance" && c.kind !== "history"
  )

// Each fact goes by a short ref, not its id: the model writes one per claim, and slug ids were most of its output.
const ref = (i: number) => `c${i + 1}`

/**
 * The resume the check reads, in the store's fixed chunk order, so it is the same for every posting and stays
 * cached.
 */
const resumeBlock = (kb: KnowledgeBase) =>
  `RESUME\n${facts(kb)
    .map((c, i) => `<chunk id="${ref(i)}">\n${c.header}\n${c.text}\n</chunk>`)
    .join("\n")}`

/** A passage's flagged claims. A claim with no quote stands for the whole passage. */
type Verdict = { claim?: string; reason: string }[]

type Passage = { location: string; text: string; hash: string }

const sha = (text: string) => createHash("sha256").update(text).digest("hex")

/**
 * What a stored verdict was judged against: the facts, numbered in the order the check reads them, and the check's
 * own instructions. Any change sends every passage back to the model.
 */
const factsHash = (kb: KnowledgeBase) =>
  sha(
    [
      SYSTEM,
      JSON.stringify(z.toJSONSchema(ClaimsSchema)),
      resumeBlock(kb),
    ].join("\n")
  )

/**
 * A passage by its kind and normalized text, not its place: the same bullet is the same claim in any application.
 * A bullet keeps its role (B0 of B0.3), since it claims the work was done there.
 */
export const passageHash = ({ location, text }: Omit<Passage, "hash">) =>
  sha(
    `${location.replace(/\.\d+$|\d+$/, "")}\n${text.normalize("NFC").replace(/\s+/g, " ").trim()}`
  )

// Stored verdicts only save calls, so a store that cannot be read or written means checking every passage again.
async function storedVerdicts(facts: string, passages: string[]) {
  const rows = await query<{
    passage_hash: string
    unsupported: Verdict
    model: string
  }>(
    "select passage_hash, unsupported, model from claim_verdicts where facts_hash = $1 and passage_hash = any($2)",
    [facts, passages]
  ).catch((error: Error) => {
    console.warn(`Could not read stored claim verdicts: ${error.message}`)
    return []
  })
  return new Map(rows.map((r) => [r.passage_hash, r]))
}

/**
 * Stores new verdicts, and drops those judged against other facts: there is one resume, so they can only be stale.
 */
async function storeVerdicts(
  facts: string,
  verdicts: Map<string, Verdict>,
  model: string
) {
  if (!verdicts.size) return
  await query(
    `with pruned as (delete from claim_verdicts where facts_hash <> $1)
     insert into claim_verdicts (facts_hash, passage_hash, unsupported, model)
     select $1, v->>'passage', v->'unsupported', $3 from jsonb_array_elements($2::jsonb) v
     on conflict (facts_hash, passage_hash)
     do update set unsupported = excluded.unsupported, model = excluded.model, checked_at = now()`,
    [
      facts,
      JSON.stringify(
        [...verdicts].map(([passage, unsupported]) => ({
          passage,
          unsupported,
        }))
      ),
      model,
    ]
  ).catch((error: Error) =>
    console.warn(`Could not store claim verdicts: ${error.message}`)
  )
}

/**
 * Faithfulness check: every passage is compared with the whole resume, not only the chunks the writer was
 * shown, so a claim the resume supports elsewhere is not flagged. A passage that passed before against the same facts
 * is not sent again, so a recheck after a revise sends only the passages the revise changed and those still flagged.
 */
export async function checkClaims(
  kb: KnowledgeBase,
  docs: GeneratedDocs,
  runId?: string
): Promise<ClaimCheck> {
  // The headline is a short pitch, not a factual claim, so only the checks below read it.
  const passages = claimPassages(docs, kb)
    .filter((p) => p.location !== "H")
    .map((p) => ({ ...p, hash: passageHash(p) }))
  const hash = factsHash(kb)
  const stored = await storedVerdicts(hash, [
    ...new Set(passages.map((p) => p.hash)),
  ])
  // One of each, since a passage repeated within the documents gets the same verdict.
  const unchecked = [
    ...new Map(
      passages.filter((p) => !stored.has(p.hash)).map((p) => [p.hash, p])
    ).values(),
  ]
  const fresh = unchecked.length
    ? await modelVerdicts(kb, unchecked, runId)
    : undefined
  if (fresh) await storeVerdicts(hash, fresh.passed, fresh.model)
  const verdict = (p: Passage) =>
    stored.get(p.hash)?.unsupported ?? fresh?.verdicts.get(p.hash) ?? []
  return {
    checkedAt: new Date().toISOString(),
    model: fresh?.model ?? stored.values().next().value?.model ?? "",
    unsupported: [
      ...passages.flatMap((p) =>
        verdict(p).flatMap(({ claim, reason }) =>
          claim === undefined ? [] : [{ location: p.location, claim, reason }]
        )
      ),
      ...passages.flatMap((p) =>
        verdict(p).flatMap(({ claim, reason }) =>
          claim === undefined
            ? [{ location: p.location, claim: p.text, reason }]
            : []
        )
      ),
      ...voiceSlips(docs, kb),
      ...droppedNumbers(docs, kb),
      ...confidentialSlips(docs, kb),
    ],
  }
}

/**
 * The model's verdict on each passage, by passage hash. Passed holds only the passages the model accounted for and
 * flagged nothing in. One it skipped was not judged, and a flag may be wrong, so either is asked about again next
 * time: a stored false flag would follow the passage into every application, and an unchanged passage the reviser
 * returns would never get a second look.
 */
async function modelVerdicts(
  kb: KnowledgeBase,
  passages: Passage[],
  runId?: string
) {
  const { value, model } = await generateJson(ClaimsSchema, {
    purpose: "check-claims",
    runId,
    context: resumeBlock(kb),
    system: SYSTEM,
    parts: [
      {
        type: "text",
        text: `PASSAGES TO CHECK\n${passages
          .map((p) => `[${p.location}] ${p.text}`)
          .join("\n\n")}`,
      },
    ],
  })
  const known = new Set(facts(kb).map((_, i) => ref(i)))
  // A passage with a quote of either kind is accounted for, so a dropped "lacks" claim does not flag its passage.
  const quoted = new Set(value.unsupported.map((c) => c.location))
  // A claim that names no real chunk is not supported, and it has no quote of its own unless the model listed it
  // as unsupported, so the whole passage stands in. The model believed the id was real, so asking it to quote
  // only then would not work.
  const unquoted = new Set(
    value.passages
      .filter(
        (p) =>
          !quoted.has(p.location) && p.evidence.some((id) => !known.has(id))
      )
      .map((p) => p.location)
  )
  const listed = new Set(value.passages.map((p) => p.location))
  const verdicts = new Map<string, Verdict>()
  const passed = new Map<string, Verdict>()
  for (const p of passages) {
    const verdict: Verdict = [
      // A statement of absence cannot overclaim, and flagging it would send an honest disclaimer to the reviser.
      ...value.unsupported
        .filter((c) => c.location === p.location && c.kind === "adds")
        .map(({ claim, reason }) => ({
          claim,
          reason: reason || "No resume chunk supports this.",
        })),
      ...(unquoted.has(p.location)
        ? [{ reason: "No resume chunk supports this." }]
        : []),
    ]
    verdicts.set(p.hash, verdict)
    if (!verdict.length && (listed.has(p.location) || quoted.has(p.location)))
      passed.set(p.hash, verdict)
  }
  return { model, verdicts, passed }
}
