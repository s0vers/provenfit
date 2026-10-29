import "server-only"

import { createHash } from "node:crypto"

import { z } from "zod"

import { routes, modelFor } from "@/lib/ai"
import { query } from "@/lib/db"
import {
  JudgementSchema,
  type JobPosting,
  type Judgement,
  type KnowledgeBase,
} from "@/lib/domain"
import { chunkTag, knowledgeBlock } from "@/lib/knowledge"
import { JUDGE_SYSTEM, postingBlock } from "@/lib/match"

const sha = (text: string) => createHash("sha256").update(text).digest("hex")

/**
 * What a stored review was judged against besides the posting: the review's prompt and schema, the model that
 * ran it, and every fact but past applications (the preferences and search rules among them, so a change of
 * location or remote counts). Search criteria are not here: the review never reads them.
 */
export function factsHash(kb: KnowledgeBase) {
  const { modelId, provider } = modelFor("judge")
  return sha(
    [
      JUDGE_SYSTEM,
      `${provider} ${modelId} ${routes.judge.effort}`,
      JSON.stringify(z.toJSONSchema(JudgementSchema)),
      JSON.stringify(kb.preferences),
      knowledgeBlock({
        ...kb,
        chunks: kb.chunks.filter((c) => c.kind !== "history"),
      }),
    ].join("\n")
  )
}

/** Lowercase words, padded with spaces, so a name matches only on whole words. */
const words = (text: string) =>
  ` ${text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()} `

/**
 * The past applications whose title or text names the posting's company: the review lowers the score for a
 * company already applied to. Writing an application so sends back only that company's postings. A loose match
 * only sends back more.
 */
const historyFor = (kb: KnowledgeBase, job: JobPosting) => {
  const company = words(job.company)
  if (!company.trim()) return []
  return kb.chunks.filter(
    (c) =>
      c.kind === "history" && words(`${c.title} ${c.text}`).includes(company)
  )
}

/**
 * The posting as the review reads it, with the past applications at its company, so a change it would not see
 * does not cost a review.
 */
export const postingHash = (kb: KnowledgeBase, job: JobPosting) =>
  sha([postingBlock(job), ...historyFor(kb, job).map(chunkTag)].join("\n"))

/**
 * The stored review of each posting, by job id, for the current facts. Stored reviews only save calls, so a store
 * that cannot be read means reviewing again.
 */
export async function storedJudgements(
  kb: KnowledgeBase,
  jobs: JobPosting[]
): Promise<Map<string, Judgement>> {
  if (!jobs.length) return new Map()
  const hashes = jobs.map((job) => postingHash(kb, job))
  const rows = await query<{ posting_hash: string; judgement: Judgement }>(
    "select posting_hash, judgement from judgements where facts_hash = $1 and posting_hash = any($2)",
    [factsHash(kb), [...new Set(hashes)]]
  ).catch((error: Error) => {
    console.warn(`Could not read stored reviews: ${error.message}`)
    return []
  })
  const byHash = new Map(rows.map((r) => [r.posting_hash, r.judgement]))
  return new Map(
    jobs.flatMap((job, i) =>
      byHash.has(hashes[i]) ? [[job.id, byHash.get(hashes[i])!]] : []
    )
  )
}

/**
 * Stores a review, and drops those judged against other facts: there is one knowledge base, so they can only be
 * stale. A review that ran without its requirement list is not kept, so the next search reviews it properly.
 */
export async function storeJudgement(
  kb: KnowledgeBase,
  job: JobPosting,
  judgement: Judgement
) {
  if (judgement.warnings) return
  const facts = factsHash(kb)
  await query(
    `with pruned as (delete from judgements where facts_hash <> $1)
     insert into judgements (facts_hash, posting_hash, judgement) values ($1, $2, $3)
     on conflict (facts_hash, posting_hash)
     do update set judgement = excluded.judgement, judged_at = now()`,
    [facts, postingHash(kb, job), judgement]
  ).catch((error: Error) =>
    console.warn(`Could not store a review: ${error.message}`)
  )
}
