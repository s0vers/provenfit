import type { PoolClient } from "pg"

import type { EntryHeader } from "./entry"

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
