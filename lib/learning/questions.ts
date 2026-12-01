import { query } from "@/lib/db/client"
import { rankJobs } from "@/lib/jobs/matches"
import { technologies } from "@/lib/jobs/technologies"
import { forget, ingest } from "@/lib/knowledge/ingest"
import { mentioner } from "@/lib/jobs/terms"
import { namer, spellingsOnMap } from "@/lib/knowledge/map"
import { getSetting } from "@/lib/settings"
import type { LinkKind } from "@/lib/settings/links"

import { gapOf, sameTerm, yearsOf } from "./gaps"

type Row = { id: string; requirement: string; askedBy: number; askedInChat: number }

export type Question = Row & ({ kind: "ask"; question: string } | { kind: "link"; link: LinkKind })

const unanswered = () =>
  query<Row>(
    `select id, requirement, "askedBy", "askedInChat" from (
       select q.id, q.requirement, q.asked_by as "askedBy", q.created_at,
              (select count(*) from threads t where t.id = any(q.asked_in_chats))::int as "askedInChat"
       from questions q where q.answer is null
     ) asked
     where "askedBy" + "askedInChat" > 0
     order by "askedBy" + "askedInChat" desc, created_at, id`,
  )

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

export async function refreshQuestion(requirement: string) {
  await query(
    `insert into questions (requirement, asked_by)
     select $1, count(distinct j.id) from jobs j, jsonb_array_elements(j.review->'requirements') one
     where one->>'status' = 'open' and lower(one->>'text') = lower($1)
     having count(distinct j.id) > 0
     on conflict (requirement) do update set asked_by = excluded.asked_by
       where questions.answer is null`,
    [requirement],
  )
}

export async function openQuestions(limit: number, leaveOut: string[] = []): Promise<Question[]> {
  const [rows, contact, answered] = await Promise.all([
    unanswered(),
    getSetting("contact"),
    query<{ requirement: string; answer: "yes" | "no" }>(
      "select requirement, answer from questions where answer is not null",
    ),
  ])
  const had = new Set<LinkKind>(contact?.links?.map((link) => link.kind))
  const plain = new Map<string, "yes" | "no" | null>([
    ...rows.map((row) => [sameTerm(row.requirement), null] as const),
    ...answered.map((row) => [sameTerm(row.requirement), row.answer] as const),
  ])
  const waits = (requirement: string) => {
    const about = yearsOf(requirement)
    return about !== null && plain.has(about) && plain.get(about) !== "yes"
  }
  const questions: Question[] = []
  for (const row of rows) {
    if (leaveOut.includes(row.id) || waits(row.requirement)) continue
    const gap = gapOf(row.requirement)
    if (gap.kind === "ask") questions.push({ ...row, kind: "ask", question: gap.question })
    else if (gap.kind === "link" && !had.has(gap.link)) {
      had.add(gap.link)
      questions.push({ ...row, kind: "link", link: gap.link })
    }
  }
  return questions.slice(0, limit)
}

export const gapNodeJobs = 2

type Asked = Extract<Question, { kind: "ask" }>

export type GapNode = { key: string; name: string; cluster: string; questions: Asked[] }

const spellingsOf = (tech: (typeof technologies)[number]) => [tech.name, ...tech.spellings]

function missingTerms(requirement: string, onMap: Set<string>) {
  const named = namer(requirement)
  const found = technologies.flatMap((tech) => {
    const spellings = spellingsOf(tech).filter(named)
    return spellings.length ? [{ tech, spellings: spellings.map((one) => one.toLowerCase()) }] : []
  })
  const longer = (spelling: string, tech: unknown) =>
    found.some(
      (other) =>
        other.tech !== tech &&
        other.spellings.some((one) => one.length > spelling.length && one.includes(spelling)),
    )
  return found
    .filter(({ tech, spellings }) => spellings.some((spelling) => !longer(spelling, tech)))
    .filter(({ tech }) => !spellingsOf(tech).some((spelling) => onMap.has(spelling.toLowerCase())))
    .map(({ tech }) => tech)
}

export async function gapNodes(): Promise<GapNode[]> {
  const [rows, onMap] = await Promise.all([unanswered(), spellingsOnMap()])
  const nodes = new Map<string, GapNode>()
  for (const row of rows) {
    if (row.askedBy < gapNodeJobs) continue
    const gap = gapOf(row.requirement)
    if (gap.kind !== "ask") continue
    for (const tech of missingTerms(row.requirement, onMap)) {
      const key = `gap:${tech.name.toLowerCase()}`
      const node = nodes.get(key) ?? { key, name: tech.name, cluster: tech.category, questions: [] }
      node.questions.push({ ...row, kind: "ask", question: gap.question })
      nodes.set(key, node)
    }
  }
  return [...nodes.values()].sort((a, b) => a.key.localeCompare(b.key))
}

const statesSelf =
  /\b(?:i|i've|i'm|i'd)\s+(?:have\s+|had\s+|am\s+|was\s+|also\s+|already\s+|been\s+)*(?:used|using|use|know|knew|worked|working|work|built|building|build|wrote|written|write|ran|run|running|led|lead|leading|managed|manage|managing|shipped|ship|deployed|deploy|developed|develop|maintained|maintain|learned|learnt|learning|studied|done|did|have|had)\b|\bmy\s+(?:experience|background|skills?|work|projects?)\s+(?:with|in|on|using|includes?|covers?)\b/i
const holdsLink = /https?:\/\/|\bwww\.|\b[\w-]+\.[a-z]{2,}\/\S/i
const postingLine =
  /^(?:[-*•·]|\d+[.)])\s|^(?:about (?:us|the role|the job|you)|requirements|responsibilities|qualifications|what you(?:'ll| will)|who you are|benefits|our stack|role overview|company overview|job description|the role)\b|^(?:we are|we're|we have|we've|our)\b|:$/i
const shoutedLine = /^[^a-z]*[A-Z]{3,}[^a-z]*$/

function ownSentences(said: string) {
  if (holdsLink.test(said)) return []
  const lines = said
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean)
  const end = lines.findIndex((line) => postingLine.test(line) || shoutedLine.test(line))
  return (end < 0 ? lines : lines.slice(0, end))
    .flatMap((line) => line.split(/(?<=[.!?])\s+/))
    .filter((sentence) => statesSelf.test(sentence))
}

export async function askFromChat(said: string, threadId: string): Promise<string[]> {
  const sentences = ownSentences(said)
  if (!sentences.length) return []
  const onMap = await spellingsOnMap()
  const missing = [
    ...new Map(
      sentences
        .flatMap((sentence) => missingTerms(sentence, onMap))
        .map((tech) => [tech.name, tech]),
    ).values(),
  ]
  if (!missing.length) return []
  const facts = await query<{ text: string }>("select text from chunks where retired_at is null")
  const mentioners = facts.map((fact) => mentioner(fact.text))
  const unknown = missing.filter(
    (tech) => !mentioners.some((mentions) => spellingsOf(tech).some(mentions)),
  )
  for (const tech of unknown)
    await query(
      `insert into questions (requirement, asked_by, asked_in_chats) values ($1, 0, array[$2::uuid])
       on conflict (requirement) do update
       set asked_in_chats = array(select distinct unnest(questions.asked_in_chats || excluded.asked_in_chats))
       where questions.answer is null`,
      [tech.name, threadId],
    )
  return unknown.map((tech) => tech.name)
}

export async function afterFactsChanged() {
  await query(
    `update jobs set review_stale = true
     where review is not null
       and exists (select 1 from jsonb_array_elements(review->'requirements') one
                   where one->>'status' = 'open')`,
  )
  await rankJobs()
}

export async function afterFactRetired(factId: string) {
  await query(
    `update jobs set review_stale = true
     where review is not null
       and exists (select 1 from jsonb_array_elements(review->'requirements') one,
                                 jsonb_array_elements(one->'evidence') cited
                   where cited->>'factId' = $1)`,
    [factId],
  )
  await query(
    `update applications set stale = true
     where jsonb_path_exists(
       jsonb_build_array(resume, cv, cover_letter),
       '$.**.factId ? (@ == $id)',
       jsonb_build_object('id', $1::text))`,
    [factId],
  )
}

async function proveCases(requirement: string, factIds: string[]) {
  if (!factIds.length) return
  await query(
    `update retrieval_cases set needed = array(select distinct unnest(needed || $2::uuid[]))
     where lower(text) = lower($1)`,
    [requirement, factIds],
  )
}

const answerDocument = (id: string, requirement: string) => `question ${id}: ${requirement}`

export async function answerQuestion(id: string, yes: boolean): Promise<string | null> {
  const [asked] = await query<{ requirement: string }>(
    "select requirement from questions where id = $1 and answer is null",
    [id],
  )
  if (!asked) return null
  const gap = gapOf(asked.requirement)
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
  if (!question || !yes || gap.kind !== "ask") return null
  const stored = await ingest({
    collection: "other",
    origin: "question",
    name: `Your answer: ${question.requirement}`,
    content: answerDocument(id, question.requirement),
    facts: [gap.fact],
  })
  await proveCases(question.requirement, stored.factIds ?? [])
  await afterFactsChanged()
  return gap.fact
}

export async function undoAnswer(id: string) {
  const [question] = await query<{ requirement: string }>(
    `update questions set answer = null, answered_at = null where id = $1 and answer is not null
     returning requirement`,
    [id],
  )
  if (question && (await forget(answerDocument(id, question.requirement))))
    await afterFactsChanged()
}
