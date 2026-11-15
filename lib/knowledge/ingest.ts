import { createHash } from "node:crypto"

import { pool, query } from "@/lib/db/client"

import type { Collection } from "./collections"
import { embed } from "./embed"
import { insertEntries, type NewEntry } from "./entries"

type NewDocument = {
  collection: Collection
  /** Where it came from: "upload", "github", "chat" or "question". */
  origin: string
  name: string
  /** The whole original text. Its hash is how a second copy of the same document is recognised. */
  content: string
  /** The statements taken from it that belong to no entry, one fact each. */
  facts: string[]
  /** The parts of the user's background it lists, in its order, each with the facts listed under it. */
  entries?: NewEntry[]
  /** An entry already stored that the facts with no entry of their own belong to. */
  into?: string
}

const hashOf = (content: string) => createHash("sha256").update(content).digest("hex")
const clean = (texts: string[]) => texts.map((fact) => fact.trim()).filter(Boolean)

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
  const entries = (document.entries ?? []).map((entry) => ({ ...entry, facts: clean(entry.facts) }))
  const facts = [
    ...clean(document.facts).map((text) => ({ text, entry: -1 })),
    ...entries.flatMap((entry, at) => entry.facts.map((text) => ({ text, entry: at }))),
  ]
  // Embedding takes seconds, so it runs before the transaction opens.
  const vectors = await embed(
    facts.map((fact) => fact.text),
    "document",
  )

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
    const entryIds = await insertEntries(client, documentId, entries)
    const factIds: string[] = []
    // Each fact is stamped as it is written, not with the transaction's time, so the bullets under an entry
    // keep the document's order.
    for (const [index, fact] of facts.entries()) {
      const { rows } = await client.query<{ id: string }>(
        `insert into chunks (document_id, collection, text, embedding, entry_id, created_at)
         values ($1, $2, $3, $4, $5, clock_timestamp()) returning id`,
        [
          documentId,
          document.collection,
          fact.text,
          JSON.stringify(vectors[index]),
          entryIds[fact.entry] ?? document.into ?? null,
        ],
      )
      factIds.push(rows[0].id)
    }
    await client.query("commit")
    return { documentId, factIds, added: facts.length, duplicate: false }
  } catch (error) {
    await client.query("rollback")
    throw error
  } finally {
    client.release()
  }
}

/**
 * The live facts stored from this exact text as a resume, and whether its entries were read. Null when it is not
 * stored. A resume stored before entries existed is read once more for its structure.
 */
export async function storedResume(content: string) {
  const rows = await query<{ text: string | null; structured: boolean }>(
    `select c.text, d.entries_read as structured
     from documents d left join chunks c on c.document_id = d.id and c.retired_at is null
     where d.collection = 'resume' and d.content_hash = $1
     order by c.created_at, c.id`,
    [hashOf(content)],
  )
  if (!rows.length) return null
  return { structured: rows[0].structured, facts: rows.flatMap((row) => row.text ?? []) }
}

/**
 * Files the facts of a stored resume under the entries now read from it. A fact whose words are unchanged keeps
 * its id, so a document that cites it still does and its history stays; a new one is added. Returns how many
 * were added, and every fact it filed or wrote.
 */
export async function fileUnderEntries(document: NewDocument & { entries: NewEntry[] }) {
  const entries = document.entries.map((entry) => ({ ...entry, facts: clean(entry.facts) }))
  const facts = [
    ...clean(document.facts).map((text) => ({ text, entry: -1 })),
    ...entries.flatMap((entry, at) => entry.facts.map((text) => ({ text, entry: at }))),
  ]
  const [stored] = await query<{ id: string }>(
    "select id from documents where collection = $1 and content_hash = $2",
    [document.collection, hashOf(document.content)],
  )
  if (!stored) return { documentId: null, factIds: [], added: 0 }
  const known = await query<{ id: string; text: string }>(
    "select id, text from chunks where document_id = $1 and retired_at is null order by created_at, id",
    [stored.id],
  )
  const unused = [...known]
  const matched = facts.map((fact) => {
    const at = unused.findIndex((one) => one.text === fact.text)
    return at < 0 ? null : unused.splice(at, 1)[0].id
  })
  const fresh = facts.filter((_, index) => !matched[index])
  // Embedding takes seconds, so it runs before the transaction opens.
  const vectors = await embed(
    fresh.map((fact) => fact.text),
    "document",
  )
  const client = await pool.connect()
  try {
    await client.query("begin")
    await client.query("update documents set entries_read = true where id = $1", [stored.id])
    const entryIds = await insertEntries(client, stored.id, entries)
    let next = 0
    const factIds: string[] = []
    for (const [index, fact] of facts.entries()) {
      const entryId = entryIds[fact.entry] ?? null
      const id = matched[index]
      if (id) await client.query("update chunks set entry_id = $2 where id = $1", [id, entryId])
      const { rows } = id
        ? { rows: [{ id }] }
        : await client.query<{ id: string }>(
            `insert into chunks (document_id, collection, text, embedding, entry_id, created_at)
             values ($1, $2, $3, $4, $5, clock_timestamp()) returning id`,
            [stored.id, document.collection, fact.text, JSON.stringify(vectors[next++]), entryId],
          )
      factIds.push(rows[0].id)
    }
    await client.query("commit")
    return { documentId: stored.id, factIds, added: fresh.length }
  } catch (error) {
    await client.query("rollback")
    throw error
  } finally {
    client.release()
  }
}
