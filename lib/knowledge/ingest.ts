import { createHash } from "node:crypto"

import { pool, query } from "@/lib/db/client"

import type { Collection } from "./collections"
import { embed } from "./embed"

type NewDocument = {
  collection: Collection
  /** Where it came from: "upload", "github", "chat" or "question". */
  origin: string
  name: string
  /** The whole original text. Its hash is how a second copy of the same document is recognised. */
  content: string
  /** The statements taken from it, one fact each. */
  facts: string[]
}

const hashOf = (content: string) => createHash("sha256").update(content).digest("hex")

/**
 * The collection this exact text is already stored in, or null. Asked before a model reads a document, so the
 * same upload is never paid for twice.
 */
export async function storedCollection(content: string): Promise<Collection | null> {
  const [row] = await query<{ collection: Collection }>(
    "select collection from documents where content_hash = $1 limit 1",
    [hashOf(content)],
  )
  return row?.collection ?? null
}

/**
 * Gives the stored copy of this text a new name, as when a page read from a chat, or a PDF attached there, is
 * read again from the user's link to it, so its facts are listed under that link.
 */
export async function nameDocument(content: string, name: string) {
  await query("update documents set name = $2 where content_hash = $1 and name <> $2", [
    hashOf(content),
    name,
  ])
}

/**
 * Deletes the stored copy of this text and its facts, as if it had never been given: an answer the user took
 * back at once. Whether there was one to delete.
 */
export async function forget(content: string) {
  const rows = await query("delete from documents where content_hash = $1 returning id", [
    hashOf(content),
  ])
  return rows.length > 0
}

/** Stores a document and its facts in one collection. A document already stored there is left as it is. */
export async function ingest(document: NewDocument) {
  const hash = hashOf(document.content)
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
