import { query } from "@/lib/db/client"
import { rankAllSearches } from "@/lib/jobs/matches"
import { ingest } from "@/lib/knowledge/ingest"

export type Question = { id: string; requirement: string; askedBy: number }

/**
 * Rebuilds the gap questions from the reviews as they stand: one per requirement that is open in some review,
 * counted by how many reviews leave it open. It asks no model. A question the user already answered is kept as
 * answered, so it is never asked twice.
 */
export async function refreshQuestions() {
  await query("update questions set asked_by = 0 where answer is null")
  await query(
    `insert into questions (requirement, asked_by)
     select min(one->>'text'), count(distinct m.id)
     from matches m, jsonb_array_elements(m.review->'requirements') one
     where one->>'status' = 'open'
     group by lower(one->>'text')
     on conflict (requirement) do update set asked_by = excluded.asked_by
       where questions.answer is null`,
  )
}

/** The unanswered questions the most reviews are waiting on. */
export async function openQuestions(limit: number): Promise<Question[]> {
  return query<Question>(
    `select id, requirement, asked_by as "askedBy" from questions
     where answer is null and asked_by > 0
     order by asked_by desc, created_at, id limit $1`,
    [limit],
  )
}

/**
 * Marks every review that leaves something open as stale, and ranks everything again. New facts can only help
 * a review by proving what was open, so those are the reviews worth running again.
 */
export async function afterFactsChanged() {
  await query(
    `update matches set stale = true
     where review is not null
       and exists (select 1 from jsonb_array_elements(review->'requirements') one
                   where one->>'status' = 'open')`,
  )
  await rankAllSearches()
}

/**
 * Marks every review and written document that cites a fact as stale. The fact was changed or removed, so what
 * it proved may no longer hold.
 */
export async function afterFactRetired(factId: string) {
  await query(
    `update matches set stale = true
     where review is not null
       and exists (select 1 from jsonb_array_elements(review->'requirements') one,
                                 jsonb_array_elements(one->'evidence') cited
                   where cited->>'factId' = $1)`,
    [factId],
  )
  // A document's lines sit at different depths in each kind, so the fact is looked for at any depth.
  await query(
    `update applications set stale = true
     where jsonb_path_exists(
       jsonb_build_array(resume, cv, cover_letter),
       '$.**.factId ? (@ == $id)',
       jsonb_build_object('id', $1::text))`,
    [factId],
  )
}

/**
 * Records the user's answer to a gap question. A yes becomes a fact with the user as its source, which is the
 * fastest way the facts grow. A no is remembered so the question is not asked again.
 */
export async function answerQuestion(id: string, yes: boolean) {
  const [question] = await query<{ requirement: string }>(
    `update questions set answer = $2, answered_at = now() where id = $1 and answer is null
     returning requirement`,
    [id, yes ? "yes" : "no"],
  )
  if (!question || !yes) return
  await ingest({
    collection: "other",
    origin: "question",
    name: `Your answer: ${question.requirement}`,
    content: `question ${id}: ${question.requirement}`,
    facts: [`Has ${question.requirement}, as the user confirmed when asked.`],
  })
  await afterFactsChanged()
}
