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
import { knowledgeBlock } from "@/lib/knowledge"
import { postingBlock } from "@/lib/match"

/**
 * Bump when the review changes in a way the hashes below cannot see: its prompt, the must-have cap, or how it
 * gathers evidence, all of which live in lib/match.ts.
 */
const REVIEW_VERSION = 1

const sha = (text: string) => createHash("sha256").update(text).digest("hex")

/**
 * What a stored review was judged against besides the posting: every fact (the preferences, search rules and
 * past applications among them, so a change of location, remote, or a new application counts), the review's
 * schema, and the model that ran it. Search criteria are not here: the review never reads them.
 */
export function factsHash(kb: KnowledgeBase) {
  const { modelId, provider } = modelFor("judge")
  return sha(
    [
      `review ${REVIEW_VERSION}`,
      `${provider} ${modelId} ${routes.judge.effort}`,
      JSON.stringify(z.toJSONSchema(JudgementSchema)),
      JSON.stringify(kb.preferences),
      knowledgeBlock(kb),
    ].join("\n")
  )
}

/** The posting as the review reads it, so a change it would not see does not cost a review. */
export const postingHash = (job: JobPosting) => sha(postingBlock(job))

/**
 * The stored review of each posting, by job id, for the current facts. Stored reviews only save calls, so a store
 * that cannot be read means reviewing again.
 */
export async function storedJudgements(
  kb: KnowledgeBase,
  jobs: JobPosting[]
): Promise<Map<string, Judgement>> {
  if (!jobs.length) return new Map()
  const hashes = jobs.map(postingHash)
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
    [facts, postingHash(job), judgement]
  ).catch((error: Error) =>
    console.warn(`Could not store a review: ${error.message}`)
  )
}
