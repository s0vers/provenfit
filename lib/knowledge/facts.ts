import "server-only"

import { toVector, transaction } from "@/lib/db"
import type {
  ChangeSummary,
  Chunk,
  ChunkKind,
  FactSnapshot,
} from "@/lib/domain"
import { EMBEDDING_MODEL } from "@/lib/embedding-config"
import { contentHash, embedFacts, vectorFits } from "@/lib/knowledge/embedding"
import { store } from "@/lib/store"

export type FactChange =
  | { op: "upsert"; fact: Chunk; vector?: number[] }
  | { op: "retire"; id: string }

const kindLabels: Record<ChunkKind, string> = {
  summary: "summary",
  experience: "work experience",
  project: "project",
  skills: "skills",
  education: "education",
  certifications: "certifications",
  about: "own words",
  preferences: "job preferences",
  note: "background",
  guidance: "job search rule",
  history: "application history",
}

export function factHeader(kind: ChunkKind, title: string, name: string) {
  return `${name || "The candidate"}'s ${kindLabels[kind]}: ${title}.`
}

const snapshot = ({
  kind,
  title,
  header,
  text,
  status,
  note,
}: Chunk): FactSnapshot => ({ kind, title, header, text, status, note })

const sameFact = (a: Chunk, b: Chunk) =>
  a.kind === b.kind &&
  a.title === b.title &&
  a.header === b.header &&
  a.text === b.text &&
  a.status === b.status &&
  a.note === b.note &&
  (a.experienceIndex ?? null) === (b.experienceIndex ?? null)

export const emptySummary = (): ChangeSummary => ({
  added: [],
  updated: [],
  retired: [],
  unchanged: 0,
  embedded: 0,
  conflicts: [],
  eventIds: [],
})

/**
 * The one way facts change. Each upsert is compared with what is stored: identical facts are skipped,
 * changed ones are written with a history entry, and only facts whose embedded text changed are embedded
 * again, so a new resume that repeats most of the old one costs a handful of embeddings, not all of them.
 */
export async function applyChanges(
  changes: FactChange[],
  source: string,
  reason = ""
): Promise<ChangeSummary> {
  const summary = emptySummary()
  if (!changes.length) return summary
  const existing = await store.facts(
    changes.map((c) => (c.op === "upsert" ? c.fact.id : c.id))
  )

  const upserts = changes
    .filter(
      (c): c is Extract<FactChange, { op: "upsert" }> => c.op === "upsert"
    )
    .filter((c) => {
      const old = existing.get(c.fact.id)
      const same = old && old.status !== "retired" && sameFact(old, c.fact)
      if (same) summary.unchanged++
      return !same
    })
  const stale = upserts.filter(
    (c) => !vectorFits(existing.get(c.fact.id), c.fact)
  )
  const toEmbed = stale.filter((c) => !c.vector)
  const vectors = toEmbed.length
    ? await embedFacts(toEmbed.map((c) => c.fact))
    : []
  const fresh = new Map(toEmbed.map((c, i) => [c.fact.id, vectors[i]]))
  summary.embedded = stale.length

  await transaction(async (db) => {
    for (const { fact: f, vector: given } of upserts) {
      const old = existing.get(f.id)
      const vector = given ?? fresh.get(f.id)
      const values = [
        f.id,
        f.kind,
        f.title,
        f.header,
        f.context,
        f.text,
        f.experienceIndex ?? null,
        f.status,
        f.source,
        f.note,
        contentHash(f),
      ]
      if (vector) {
        await db.query(
          `insert into chunks (id, kind, title, header, context, text, experience_index, status, source, note, content_hash, embedding_model, embedding, updated_at)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, now())
           on conflict (id) do update set kind = $2, title = $3, header = $4, context = $5, text = $6, experience_index = $7,
             status = $8, source = $9, note = $10, content_hash = $11, embedding_model = $12, embedding = $13, updated_at = now()`,
          [...values, EMBEDDING_MODEL, toVector(vector)]
        )
      } else {
        await db.query(
          `update chunks set kind = $2, title = $3, header = $4, context = $5, text = $6, experience_index = $7,
             status = $8, source = $9, note = $10, content_hash = $11, updated_at = now() where id = $1`,
          values
        )
      }
      const revived = !old || old.status === "retired"
      ;(revived ? summary.added : summary.updated).push(f.id)
      const { rows } = await db.query<{ id: string }>(
        "insert into chunk_events (chunk_id, action, source, reason, before, after) values ($1, $2, $3, $4, $5, $6) returning id",
        [
          f.id,
          revived ? "added" : "updated",
          source,
          reason,
          old && !revived ? snapshot(old) : null,
          snapshot(f),
        ]
      )
      summary.eventIds.push(Number(rows[0].id))
    }
    for (const change of changes) {
      if (change.op !== "retire") continue
      const old = existing.get(change.id)
      if (!old || old.status === "retired") continue
      await db.query(
        "update chunks set status = 'retired', updated_at = now() where id = $1",
        [change.id]
      )
      const { rows } = await db.query<{ id: string }>(
        "insert into chunk_events (chunk_id, action, source, reason, before, after) values ($1, 'retired', $2, $3, $4, $5) returning id",
        [
          change.id,
          source,
          reason,
          snapshot(old),
          { ...snapshot(old), status: "retired" },
        ]
      )
      summary.eventIds.push(Number(rows[0].id))
      summary.retired.push(change.id)
    }
  })
  return summary
}
