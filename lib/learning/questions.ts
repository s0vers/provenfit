import { query } from "@/lib/db/client"
import { rankJobs } from "@/lib/jobs/matches"
import { forget, ingest } from "@/lib/knowledge/ingest"
import { getSetting } from "@/lib/settings"
import type { LinkKind } from "@/lib/settings/links"

import { gapOf } from "./gaps"

type Row = { id: string; requirement: string; askedBy: number }

/**
 * A gap question: the requirement as the postings state it, and what the user is asked about it, a question
 * about them or a kind of link to add.
 */
export type Question = Row & ({ kind: "ask"; question: string } | { kind: "link"; link: LinkKind })

const unanswered = () =>
  query<Row>(
    `select id, requirement, asked_by as "askedBy" from questions
     where answer is null and asked_by > 0
     order by asked_by desc, created_at, id`,
  )

/**
 * Rebuilds the gap questions from the reviews as they stand: one per requirement that is open in some review,
 * counted by how many reviews leave it open. It asks no model. A question the user already answered is kept as
 * answered, so it is never asked twice.
 */
export async function refreshQuestions() {
  await query("update questions set asked_by = 0 where answer is null")
  await query(
    `insert into questions (requirement, asked_by)
     select min(one->>'text'), count(distinct j.id)
     from jobs j, jsonb_array_elements(j.review->'requirements') one
     where one->>'status' = 'open'
     group by lower(one->>'text')
     on conflict (requirement) do update set asked_by = excluded.asked_by
       where questions.answer is null`,
  )
}

/**
 * The unanswered questions the most reviews are waiting on. An instruction to applicants is never asked, and a
 * kind of link is asked for once, and only while the user has no link of that kind.
 */
export async function openQuestions(limit: number): Promise<Question[]> {
  const [rows, contact] = await Promise.all([unanswered(), getSetting("contact")])
  const had = new Set<LinkKind>(contact?.links?.map((link) => link.kind))
  const questions: Question[] = []
  for (const row of rows) {
    const gap = gapOf(row.requirement)
    if (gap.kind === "ask") questions.push({ ...row, kind: "ask", question: gap.question })
    else if (gap.kind === "link" && !had.has(gap.link)) {
      had.add(gap.link)
      questions.push({ ...row, kind: "link", link: gap.link })
    }
  }
  return questions.slice(0, limit)
}

/**
 * Marks every review that leaves something open as stale, and ranks everything again. New facts can only help
 * a review by proving what was open, so those are the reviews worth running again.
 */
export async function afterFactsChanged() {
  await query(
    `update jobs set review_stale = true
     where review is not null
       and exists (select 1 from jsonb_array_elements(review->'requirements') one
                   where one->>'status' = 'open')`,
  )
  await rankJobs()
}

/**
 * Marks every review and written document that cites a fact as stale. The fact was changed or removed, so what
 * it proved may no longer hold.
 */
export async function afterFactRetired(factId: string) {
  await query(
    `update jobs set review_stale = true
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

// The document a yes is stored as, so Undo finds it again.
const answerOf = (id: string, requirement: string) => `question ${id}: ${requirement}`

/**
 * Records the user's answer to a gap question. A yes becomes a fact with the user as its source, which is the
 * fastest way the facts grow. A no is remembered so the question is not asked again. Returns the fact saved, or
 * null when nothing was.
 */
export async function answerQuestion(id: string, yes: boolean): Promise<string | null> {
  const [asked] = await query<{ requirement: string }>(
    "select requirement from questions where id = $1 and answer is null",
    [id],
  )
  if (!asked) return null
  const gap = gapOf(asked.requirement)
  // A link is added on Profile, not by answering. No dismisses every requirement asking for that kind.
  if (gap.kind === "link") {
    if (yes) return null
    const same = (await unanswered()).filter((row) => {
      const other = gapOf(row.requirement)
      return other.kind === "link" && other.link === gap.link
    })
    await query("update questions set answer = 'no', answered_at = now() where id = any($1)", [
      same.map((row) => row.id),
    ])
    return null
  }
  const [question] = await query<{ requirement: string }>(
    `update questions set answer = $2, answered_at = now() where id = $1 and answer is null
     returning requirement`,
    [id, yes ? "yes" : "no"],
  )
  // An instruction to applicants is never asked, so it never saves a fact.
  if (!question || !yes || gap.kind !== "ask") return null
  await ingest({
    collection: "other",
    origin: "question",
    name: `Your answer: ${question.requirement}`,
    content: answerOf(id, question.requirement),
    facts: [gap.fact],
  })
  await afterFactsChanged()
  return gap.fact
}

/**
 * Takes an answer back, as the user does with Undo just after giving it: the fact a yes saved is deleted, not
 * kept as history, and the question is asked again.
 */
export async function undoAnswer(id: string) {
  const [question] = await query<{ requirement: string }>(
    `update questions set answer = null, answered_at = null where id = $1 and answer is not null
     returning requirement`,
    [id],
  )
  if (question && (await forget(answerOf(id, question.requirement)))) await afterFactsChanged()
}
