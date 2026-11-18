import type { PoolClient } from "pg"

import { query } from "@/lib/db/client"
import { linkCore } from "@/lib/settings/links"

import type { EntryHeader } from "./entry"
import type { Fact } from "./retrieve"

/** An entry as a document gives it: its header and the facts listed under it, in order. */
export type NewEntry = EntryHeader & { facts: string[] }

/**
 * Writes a document's entries after the ones already stored, inside the caller's transaction, and returns their
 * ids in the order given.
 */
export async function insertEntries(client: PoolClient, documentId: string, entries: NewEntry[]) {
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
  return ids
}

// Words that carry no claim of their own, left out when two facts are compared.
const small = new Set(
  "a an and as at by for from in into of on or the to with while its it is was were has had have this that their including across".split(
    " ",
  ),
)

/** A fact's words as compared: lower case, small words left out, and -s, -ed and -ing taken off. */
function wordsOf(text: string) {
  return new Set(
    (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
      .filter((word) => !small.has(word))
      .map((word) => word.replace(/(?:ing|ed|es|s)$/, "") || word),
  )
}

/**
 * How much of the shorter fact the longer one says, from 0 to 1: the share of its words found in the other.
 * Measured on a user's resume and site, a fact and its restatement score 0.75 to 1, and two different facts at
 * most 0.67, which embeddings could not tell apart.
 */
export function overlap(a: string, b: string) {
  const [shorter, longer] = [wordsOf(a), wordsOf(b)].sort((x, y) => x.size - y.size)
  if (!shorter.size) return 0
  let found = 0
  for (const word of shorter) if (longer.has(word)) found++
  return found / shorter.size
}

/** The score at or above which one fact restates another. */
export const restating = 0.7

const months = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ")

/** The first date a text gives, as a year and a month when it names one: "Oct 2024" is "2024-10". */
function firstDate(text: string) {
  const found = text.match(/\b(?:([a-z]{3})[a-z]*\.?\s+)?((?:19|20)\d\d)\b/i)
  if (!found) return null
  const month = months.indexOf(found[1]?.toLowerCase() ?? "")
  return { shown: found[0], key: month < 0 ? found[2] : `${found[2]}-${month + 1}` }
}

/** An older fact that says what a fact of the new resume says, and where it came from. */
export type Restated = { id: string; text: string; source: string }

/**
 * The older facts a new resume restates, and the dates they give that it does not. Older facts are those in
 * use in `resume` and `other` that belong to no entry, and those of the entries given in `replaced`; the facts
 * this upload wrote are never older. `gone` are the replaced entries' facts it does not restate. Nothing is
 * retired here: the user decides on the card.
 */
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

/**
 * The visible project at this address, such as a project on the user's resume that links to its repository, or
 * null. Addresses are compared without their scheme and case, so `S0vers` and `s0vers` are one.
 */
export async function projectAt(link: string) {
  const rows = await query<{ id: string; link: string }>(
    "select id, link from entries where kind = 'project' and not hidden and link <> '' order by position",
  )
  return rows.find((row) => linkCore(row.link) === linkCore(link))?.id ?? null
}

/**
 * Moves the facts of each repository read earlier into the project of this document that links to it, and
 * drops the repository's own entry, so the project the user named on their resume holds what its repository
 * shows. A repository read later joins it on its own (`projectAt`).
 */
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

/**
 * Hides the entries of every resume uploaded before this one: the newest resume is the user's roles, projects
 * and education from now on. Entries made from GitHub, the user's site or their answers stay. Hidden, not
 * deleted, so their facts keep their entry and can be shown again on Profile. Returns the ids hidden.
 */
export async function replaceBase(documentId: string) {
  const rows = await query<{ id: string }>(
    `update entries set hidden = true
     where not hidden and document_id in (
       select id from documents where collection = 'resume' and origin = 'upload' and id <> $1)
     returning id`,
    [documentId],
  )
  return rows.map((row) => row.id)
}

/** An entry of the user's base, with the facts in use that belong to it, in the document's order. */
export type Entry = EntryHeader & {
  id: string
  position: number
  hidden: boolean
  facts: Fact[]
}

/** The user's base: every entry in their order, with its facts. Hidden ones only when asked for. */
export async function readBase({ hidden = false } = {}): Promise<Entry[]> {
  const entries = await query<Omit<Entry, "facts">>(
    `select id, kind, position, title, organisation, place, starts, ends, link, hidden
     from entries where $1 or not hidden order by position, id`,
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

/**
 * The entry the user means by a name, hidden ones too so one can be shown again: its title, or "Title at
 * Organisation", in any case. A visible entry wins over a hidden one of the same name.
 */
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

/** The header fields the user can change; one left out is kept. */
export type HeaderChange = Partial<Omit<EntryHeader, "kind">>

/** Changes an entry's header. Whether it was there to change. */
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

/** Hides an entry from the writer and the map, or shows it again. Whether it was there. */
export async function setEntryHidden(id: string, hidden: boolean) {
  const rows = await query<{ id: string }>(
    "update entries set hidden = $2 where id = $1 returning id",
    [id, hidden],
  )
  return rows.length > 0
}

/** Files a fact in use under another entry, or under none. Whether the fact was in use. */
export async function moveFact(factId: string, entryId: string | null) {
  const rows = await query<{ id: string }>(
    "update chunks set entry_id = $2 where id = $1 and retired_at is null returning id",
    [factId, entryId],
  )
  return rows.length > 0
}
