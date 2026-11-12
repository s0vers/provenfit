import { createHash } from "node:crypto"

import { pool } from "@/lib/db/client"

import type { Collection } from "./collections"
import { embed } from "./embed"

export type NewDocument = {
  collection: Collection
  /** Where it came from: "upload", "github", "chat" or "question". */
  origin: string
  name: string
  /** The whole original text. Its hash is how a second copy of the same document is recognised. */
  content: string
  /** The statements taken from it, one fact each. */
  facts: string[]
}

/** Stores a document and its facts in one collection. A document already stored there is left as it is. */
export async function ingest(document: NewDocument) {
  const hash = createHash("sha256").update(document.content).digest("hex")
  const facts = document.facts.map((fact) => fact.trim()).filter(Boolean)
  // Embedding takes seconds, so it runs before the transaction opens.
  const vectors = await embed(facts, "document")

  const client = await pool.connect()
  try {
    await client.query("begin")
    const inserted = await client.query<{ id: string }>(
      `insert into documents (collection, origin, name, content_hash) values ($1, $2, $3, $4)
       on conflict (collection, content_hash) do nothing returning id`,
      [document.collection, document.origin, document.name, hash],
    )
    if (!inserted.rowCount) {
      await client.query("rollback")
      return { added: 0, duplicate: true }
    }
    const documentId = inserted.rows[0].id
    for (const [index, fact] of facts.entries())
      await client.query(
        "insert into chunks (document_id, collection, text, embedding) values ($1, $2, $3, $4)",
        [documentId, document.collection, fact, JSON.stringify(vectors[index])],
      )
    await client.query("commit")
    return { documentId, added: facts.length, duplicate: false }
  } catch (error) {
    await client.query("rollback")
    throw error
  } finally {
    client.release()
  }
}
