import { query } from "@/lib/db/client"
import { ownerOf } from "@/lib/jobs/group"
import { review as reviewShape } from "@/lib/jobs/requirement"
import { mentioner } from "@/lib/jobs/terms"

import { refreshQuestion } from "./questions"

export const notProofReason = "You said the facts shown do not prove it."

export async function markNotProof(jobId: string, requirement: string, factId: string) {
  const owner = await ownerOf(jobId)
  const [row] = await query<{ review: unknown }>("select review from jobs where id = $1", [owner])
  if (!row?.review) return false
  const review = reviewShape.parse(row.review)
  const at = review.requirements.findIndex(
    (one) => one.text === requirement && one.evidence.some((cited) => cited.factId === factId),
  )
  if (at < 0) return false
  const corrected = review.requirements.map((one, index) => {
    if (index !== at) return one
    const evidence = one.evidence.filter((cited) => cited.factId !== factId)
    return evidence.length
      ? { ...one, evidence }
      : { ...one, status: "open" as const, reason: notProofReason, evidence }
  })
  await query("update jobs set review = $2 where id = $1", [
    owner,
    JSON.stringify({ ...review, requirements: corrected }),
  ])
  await query(
    `insert into retrieval_cases (site, text, wrong, job_id) values ('requirement', $1, $2, $3)`,
    [requirement, [factId], owner],
  )
  const boosts = await query<{ id: string; terms: string[] }>(
    `select id, terms from learnings
     where kind = 'retrieval' and state = 'approved' and enabled and $1 = any(fact_ids)`,
    [factId],
  )
  const mentioned = mentioner(requirement)
  const wrong = boosts.filter((one) => one.terms.some(mentioned)).map((one) => one.id)
  if (wrong.length) await query("update learnings set enabled = false where id = any($1)", [wrong])
  await refreshQuestion(requirement)
  return true
}
