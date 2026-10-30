import "server-only"

import type {
  FactEvent,
  IndexedChunk,
  KnowledgeBase,
  Preferences,
  Profile,
} from "@/lib/domain"
import { fromVector, query, toVector } from "@/lib/db"
import { EMBEDDING_MODEL } from "@/lib/embedding-config"

type ChunkRow = Omit<
  IndexedChunk,
  "vector" | "experienceIndex" | "updatedAt"
> & {
  experience_index: number | null
  updated_at: Date
  embedding: string
}

const CHUNK_COLUMNS =
  "id, kind, title, header, context, text, experience_index, status, source, note, updated_at, embedding::text as embedding"

const toChunk = ({
  experience_index,
  updated_at,
  embedding,
  ...c
}: ChunkRow): IndexedChunk => ({
  ...c,
  ...(experience_index !== null && { experienceIndex: experience_index }),
  updatedAt: updated_at.toISOString(),
  vector: fromVector(embedding),
})

export const factStore = {
  async knowledgeBase(): Promise<KnowledgeBase | null> {
    const [profile] = await query<{
      profile: Profile
      preferences: Preferences
      resume_file_name: string
      embedding_model: string
      built_at: Date
    }>("select * from profile where id = 1")
    if (!profile) return null
    const chunks = await query<ChunkRow>(
      `select ${CHUNK_COLUMNS} from chunks where status <> 'retired' order by kind, experience_index nulls last, id`
    )
    return {
      profile: profile.profile,
      preferences: profile.preferences,
      chunks: chunks.map(toChunk),
      resumeFileName: profile.resume_file_name,
      builtAt: profile.built_at.toISOString(),
    }
  },

  /** The structured profile and preferences. Facts are written separately, one at a time, by lib/knowledge. */
  saveProfile: (
    kb: Pick<KnowledgeBase, "profile" | "preferences" | "resumeFileName">
  ) =>
    query(
      `insert into profile (id, profile, preferences, resume_file_name, embedding_model, built_at)
       values (1, $1, $2, $3, $4, now())
       on conflict (id) do update set profile = $1, preferences = $2, resume_file_name = $3, embedding_model = $4, built_at = now()`,
      [kb.profile, kb.preferences, kb.resumeFileName, EMBEDDING_MODEL]
    ),

  /** Facts by id, retired ones included, with the hash and model their vector was made from. */
  async facts(ids: string[]) {
    const rows = await query<
      ChunkRow & { content_hash: string; embedding_model: string }
    >(
      `select ${CHUNK_COLUMNS}, content_hash, embedding_model from chunks where id = any($1)`,
      [ids]
    )
    return new Map(
      rows.map((r) => [
        r.id,
        {
          ...toChunk(r),
          contentHash: r.content_hash,
          embeddingModel: r.embedding_model,
        },
      ])
    )
  },

  async factsByKind(kinds: string[]) {
    return (
      await query<ChunkRow>(
        `select ${CHUNK_COLUMNS} from chunks where status <> 'retired' and kind = any($1) order by id`,
        [kinds]
      )
    ).map(toChunk)
  },

  /** Active facts closest to a vector, for duplicate and contradiction checks. */
  async nearest(vector: number[], limit: number, exclude: string[] = []) {
    const rows = await query<ChunkRow & { similarity: number }>(
      `select ${CHUNK_COLUMNS}, (1 - (embedding <=> $1::vector))::float8 as similarity from chunks
       where status <> 'retired' and not (id = any($3)) order by embedding <=> $1::vector limit $2`,
      [toVector(vector), limit, exclude]
    )
    return rows.map((r) => ({ chunk: toChunk(r), similarity: r.similarity }))
  },

  /** History, newest first, optionally of one fact or of specific entries. */
  async events({
    limit = 100,
    chunkId,
    ids,
  }: { limit?: number; chunkId?: string; ids?: number[] } = {}): Promise<
    FactEvent[]
  > {
    const rows = await query<{
      id: string
      chunk_id: string
      action: FactEvent["action"]
      source: string
      reason: string
      before: FactEvent["before"]
      after: FactEvent["after"]
      created_at: Date
    }>(
      `select * from chunk_events where ($2::text is null or chunk_id = $2) and ($3::bigint[] is null or id = any($3))
       order by id desc limit $1`,
      [limit, chunkId ?? null, ids ?? null]
    )
    return rows.map((r) => ({
      id: Number(r.id),
      chunkId: r.chunk_id,
      action: r.action,
      source: r.source,
      reason: r.reason,
      before: r.before,
      after: r.after,
      title: r.after?.title ?? r.before?.title ?? r.chunk_id,
      createdAt: r.created_at.toISOString(),
    }))
  },
}
