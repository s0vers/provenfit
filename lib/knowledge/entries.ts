import type { PoolClient } from "pg"

import { pool, query } from "@/lib/db/client"
import { linkCore } from "@/lib/settings/links"

import type { EntryHeader } from "./entry"
import type { Fact } from "./retrieve"

export type NewEntry = EntryHeader & { facts: string[] }

export const placementLock = 75860031

const isRepository = "coalesce(d.collection = 'github', false) and e.kind = 'project'"

const placingRepositories = `
with placed as (
  select e.id, e.kind, e.position, e.hidden, ${isRepository} as repository
  from entries e left join documents d on d.id = e.document_id
),
anchor as (
  select coalesce(
    (select max(position) from placed where not repository and not hidden and kind = 'project'),
    (select max(position) from placed
      where not repository and not hidden and kind in ('summary', 'skills', 'role')),
    -1) as at
),
ordered as (
  select id, (row_number() over (
    order by case when repository then (select at from anchor) else position end,
             repository, position, id) - 1)::int as next
  from placed
)
update entries e set position = ordered.next from ordered
where e.id = ordered.id and e.position <> ordered.next`

export async function insertEntries(client: PoolClient, documentId: string, entries: NewEntry[]) {
  await client.query("select pg_advisory_xact_lock($1)", [placementLock])
  const ids: string[] = []
  const {
    rows: [{ next }],
  } = await client.query<{ next: number }>(
    "select coalesce(max(position) + 1, 0)::int as next from entries",
  )
  for (const [index, entry] of entries.entries()) {
    const { rows } = await client.query<{ id: string }>(
      `insert into entries (kind, position, title, organisation, place, starts, ends, link, document_id)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id`,
      [
        entry.kind,
        next + index,
        entry.title,
        entry.organisation,
        entry.place,
        entry.starts,
        entry.ends,
        entry.link,
        documentId,
      ],
    )
    ids.push(rows[0].id)
  }
  await client.query(placingRepositories)
  return ids
}

const claimlessWords = new Set(
  "a an and as at by for from in into of on or the to with while its it is was were has had have this that their including across".split(
    " ",
  ),
)

function wordsOf(text: string) {
  return new Set(
    (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
      .filter((word) => !claimlessWords.has(word))
      .map((word) => word.replace(/(?:ing|ed|es|s)$/, "") || word),
  )
}

export function overlap(a: string, b: string) {
  const [shorter, longer] = [wordsOf(a), wordsOf(b)].sort((x, y) => x.size - y.size)
  if (!shorter.size) return 0
  let found = 0
  for (const word of shorter) if (longer.has(word)) found++
  return found / shorter.size
}

export const restating = 0.7

const months = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ")

function firstDate(text: string) {
  const found = text.match(/\b(?:([a-z]{3})[a-z]*\.?\s+)?((?:19|20)\d\d)\b/i)
  if (!found) return null
  const month = months.indexOf(found[1]?.toLowerCase() ?? "")
  return { shown: found[0], key: month < 0 ? found[2] : `${found[2]}-${month + 1}` }
}

export type Restated = { id: string; text: string; source: string }

export async function restatedBy(documentId: string, written: string[], replaced: string[] = []) {
  const fresh = await query<{ text: string; title: string; starts: string }>(
    `select c.text, e.title, case when e.kind = 'role' then e.starts else '' end as starts
     from chunks c join entries e on e.id = c.entry_id
     where e.document_id = $1 and c.retired_at is null`,
    [documentId],
  )
  const older = await query<{ id: string; text: string; source: string; entry_id: string | null }>(
    `select c.id, c.text, d.name as source, c.entry_id
     from chunks c join documents d on d.id = c.document_id
     where c.retired_at is null and c.collection in ('resume', 'other') and not (c.id = any($1))
       and (c.entry_id is null or c.entry_id = any($2))
     order by d.added_at, c.created_at, c.id`,
    [written, replaced],
  )
  const known: Restated[] = []
  const gone: Restated[] = []
  const disagrees = new Set<string>()
  for (const { entry_id, ...fact } of older) {
    const twins = fresh.filter((one) => overlap(fact.text, one.text) >= restating)
    if (!twins.length && entry_id) gone.push(fact)
    if (!twins.length) continue
    known.push(fact)
    const said = firstDate(fact.text)
    for (const twin of twins) {
      const stated = firstDate(twin.starts)
      if (said && stated && said.key !== stated.key)
        disagrees.add(
          `${fact.source} says ${twin.title} began ${said.shown}; this resume says ${twin.starts}.`,
        )
    }
  }
  return { known, gone, disagrees: [...disagrees] }
}

export async function projectAt(link: string) {
  const rows = await query<{ id: string; link: string }>(
    "select id, link from entries where kind = 'project' and not hidden and link <> '' order by position",
  )
  return rows.find((row) => linkCore(row.link) === linkCore(link))?.id ?? null
}

export async function joinRepositories(documentId: string) {
  const [projects, repositories] = await Promise.all([
    query<{ id: string; link: string }>(
      "select id, link from entries where document_id = $1 and kind = 'project' and link <> ''",
      [documentId],
    ),
    query<{ id: string; link: string }>(
      `select e.id, e.link from entries e join documents d on d.id = e.document_id
       where d.collection = 'github' and e.kind = 'project' and e.link <> ''`,
    ),
  ])
  for (const project of projects)
    for (const repository of repositories)
      if (linkCore(repository.link) === linkCore(project.link)) {
        await query("update chunks set entry_id = $2 where entry_id = $1", [
          repository.id,
          project.id,
        ])
        await query("delete from entries where id = $1", [repository.id])
      }
}

export async function replaceBase(documentId: string) {
  const client = await pool.connect()
  try {
    await client.query("begin")
    await client.query("select pg_advisory_xact_lock($1)", [placementLock])
    const { rows } = await client.query<{ id: string }>(
      `update entries set hidden = true
       where not hidden and document_id in (
         select id from documents where collection = 'resume' and origin = 'upload' and id <> $1)
       returning id`,
      [documentId],
    )
    await client.query(placingRepositories)
    await client.query("commit")
    return rows.map((row) => row.id)
  } catch (error) {
    await client.query("rollback")
    throw error
  } finally {
    client.release()
  }
}

export type Entry = EntryHeader & {
  id: string
  position: number
  hidden: boolean
  repository: boolean
  facts: Fact[]
}

export async function readBase({ hidden = false } = {}): Promise<Entry[]> {
  const entries = await query<Omit<Entry, "facts">>(
    `select e.id, e.kind, e.position, e.title, e.organisation, e.place, e.starts, e.ends, e.link,
            e.hidden, ${isRepository} as repository
     from entries e left join documents d on d.id = e.document_id
     where $1 or not e.hidden order by e.position, e.id`,
    [hidden],
  )
  const facts = await query<Omit<Fact, "source"> & { name: string; origin: string }>(
    `select c.id, c.text, c.collection, d.name, d.origin, c.entry_id as "entryId", 0::float8 as score
     from chunks c join documents d on d.id = c.document_id
     where c.retired_at is null and c.entry_id = any($1)
     order by c.created_at, c.id`,
    [entries.map((entry) => entry.id)],
  )
  return entries.map((entry) => ({
    ...entry,
    facts: facts
      .filter((fact) => fact.entryId === entry.id)
      .map(({ name, origin, ...fact }) => ({ ...fact, source: { name, origin } })),
  }))
}

export async function entryNamed(name: string): Promise<Entry | null> {
  const wanted = name.trim().toLowerCase()
  const base = await readBase({ hidden: true })
  const named = base.filter(
    (entry) =>
      entry.title.trim().toLowerCase() === wanted ||
      `${entry.title} at ${entry.organisation}`.trim().toLowerCase() === wanted,
  )
  return named.find((entry) => !entry.hidden) ?? named[0] ?? null
}

export type HeaderChange = Partial<Omit<EntryHeader, "kind">>

export async function editEntry(id: string, change: HeaderChange) {
  const rows = await query<{ id: string }>(
    `update entries set title = coalesce($2, title), organisation = coalesce($3, organisation),
       place = coalesce($4, place), starts = coalesce($5, starts), ends = coalesce($6, ends),
       link = coalesce($7, link)
     where id = $1 returning id`,
    [
      id,
      change.title ?? null,
      change.organisation ?? null,
      change.place ?? null,
      change.starts ?? null,
      change.ends ?? null,
      change.link ?? null,
    ],
  )
  return rows.length > 0
}

export async function setEntryHidden(id: string, hidden: boolean) {
  const rows = await query<{ id: string }>(
    "update entries set hidden = $2 where id = $1 returning id",
    [id, hidden],
  )
  return rows.length > 0
}

export async function moveFact(factId: string, entryId: string | null) {
  const rows = await query<{ id: string }>(
    "update chunks set entry_id = $2 where id = $1 and retired_at is null returning id",
    [factId, entryId],
  )
  return rows.length > 0
}
