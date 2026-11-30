import { pool, query } from "@/lib/db/client"

import type { Collection } from "./collections"
import { embed } from "./embed"
import { ingest } from "./ingest"

export type StoredFact = {
  id: string
  text: string
  collection: Collection
  document: { id: string; name: string; origin: string }
}

export async function listFacts(): Promise<StoredFact[]> {
  const rows = await query<{
    id: string
    text: string
    collection: Collection
    document_id: string
    name: string
    origin: string
  }>(
    `select c.id, c.text, c.collection, c.document_id, d.name, d.origin
     from chunks c join documents d on d.id = c.document_id
     where c.retired_at is null
     order by d.added_at, d.id, c.created_at, c.id`,
  )
  return rows.map(({ document_id, name, origin, ...fact }) => ({
    ...fact,
    document: { id: document_id, name, origin },
  }))
}

export async function changeFact(id: string, text: string) {
  const [vector] = await embed([text], "document")
  const client = await pool.connect()
  try {
    await client.query("begin")
    const retired = await client.query<{
      document_id: string
      collection: Collection
      entry_id: string | null
    }>(
      `update chunks set retired_at = now() where id = $1 and retired_at is null
       returning document_id, collection, entry_id`,
      [id],
    )
    if (!retired.rowCount) {
      await client.query("rollback")
      return false
    }
    const { document_id, collection, entry_id } = retired.rows[0]
    await client.query(
      `insert into chunks (document_id, collection, text, embedding, replaces, entry_id)
       values ($1, $2, $3, $4, $5, $6)`,
      [document_id, collection, text, JSON.stringify(vector), id, entry_id],
    )
    await client.query("commit")
    return true
  } catch (error) {
    await client.query("rollback")
    throw error
  } finally {
    client.release()
  }
}

export async function removeFact(id: string) {
  const rows = await query(
    "update chunks set retired_at = now() where id = $1 and retired_at is null returning id",
    [id],
  )
  return rows.length > 0
}

export const addFact = (text: string) =>
  ingest({
    collection: "other",
    origin: "you",
    name: "Added by you",
    content: `fact: ${text.toLowerCase()}`,
    facts: [text],
  })

export async function shortenKeyInFacts(key: string, short: string) {
  await query("update chunks set text = replace(text, $1, $2) where strpos(text, $1) > 0", [
    key,
    short,
  ])
}
