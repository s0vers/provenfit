import { query } from "@/lib/db/client"

import type { Collection } from "./collections"
import type { Fact } from "./retrieve"
import { route } from "./route"

export type Site = "chat" | "requirement" | "writer" | "interview"

export const retrievalsKept = 2000
const foundBeyondSent = 16
const textChars = 1000

type Subject = { jobId?: string | null; threadId?: string | null }
export type Looked = { id: string | null; facts: Fact[] }

async function record(site: Site, text: string, found: Fact[], sent: number, subject: Subject) {
  const [row] = await query<{ id: string }>(
    `insert into retrievals (site, text, found, sent, job_id, thread_id)
     values ($1, $2, $3, $4, $5, $6) returning id`,
    [
      site,
      text.slice(0, textChars),
      found.map((fact) => fact.id),
      Math.min(sent, found.length),
      subject.jobId ?? null,
      subject.threadId ?? null,
    ],
  )
  await query(
    `delete from retrievals where id in (
       select id from retrievals order by created_at desc, id offset $1
     )`,
    [retrievalsKept],
  )
  return row.id
}

const logged = (what: string) => (error: unknown) => {
  console.error(`A retrieval could not be ${what}:`, error)
  return null
}

async function notProofFor(requirement: string) {
  const rows = await query<{ id: string }>(
    `select distinct unnest(wrong)::text as id from retrieval_cases where lower(text) = lower($1)`,
    [requirement],
  )
  return new Set(rows.map((row) => row.id))
}

export async function lookUp(
  site: Site,
  text: string,
  options: { limit: number; collections?: readonly Collection[] } & Subject,
): Promise<Looked> {
  const wrong = site === "requirement" ? await notProofFor(text) : new Set<string>()
  const found = (
    await route(text, {
      limit: options.limit,
      depth: options.limit + foundBeyondSent + wrong.size,
      collections: options.collections,
    })
  )
    .filter((fact) => !wrong.has(fact.id))
    .slice(0, options.limit + foundBeyondSent)
  const id = await record(site, text, found, options.limit, options).catch(logged("recorded"))
  return { id, facts: found.slice(0, options.limit) }
}

const nothingToMark = (id: string | null, factIds: string[]) => !id || !factIds.length

export async function markUsed(id: string | null, factIds: string[]) {
  if (nothingToMark(id, factIds)) return
  await query(
    `update retrievals set used = array(select distinct one from unnest(used || $2::uuid[]) one)
     where id = $1`,
    [id, factIds],
  ).catch(logged("marked used"))
}

export async function markLater(id: string | null, factIds: string[]) {
  if (nothingToMark(id, factIds)) return
  await query(
    `update retrievals
     set later = array(select distinct one from unnest(later || $2::uuid[]) one
                       where one <> all(found[1:sent]))
     where id = $1`,
    [id, factIds],
  ).catch(logged("marked used"))
}

export const citedIn = (lines: { evidence: { factId: string }[] }[]) => [
  ...new Set(lines.flatMap((line) => line.evidence.map((one) => one.factId))),
]

export function recorder(
  site: Site,
  options: { limit: number; collections?: readonly Collection[] } & Subject,
) {
  const ids = new Map<string, string | null>()
  return {
    lookup: async (text: string) => {
      const { id, facts } = await lookUp(site, text, options)
      ids.set(text, id)
      return facts
    },
    cited: (uses: { text: string; factIds: string[] }[]) =>
      Promise.all(uses.map((one) => markUsed(ids.get(one.text) ?? null, one.factIds))),
  }
}

export async function forgetTurnsFrom(threadId: string, messageId: string) {
  await query(
    `delete from retrievals where thread_id = $1 and created_at >=
       (select created_at from messages where id = $2 and thread_id = $1)`,
    [threadId, messageId],
  )
}
