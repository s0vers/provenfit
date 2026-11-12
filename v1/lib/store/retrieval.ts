import "server-only"

import type { ChunkKind, RetrievalHit } from "@/lib/domain"
import { query, toVector } from "@/lib/db"
import { tokenize } from "@/lib/rag/lexical"

/** Reciprocal rank fusion constant from Cormack et al.; damps the dominance of any single top rank. */
const RRF_K = 60
/**
 * Weight of full-text ranks in the fusion. In the last retrieval eval (scripts/eval-retrieval.mjs), 0.5 beat 1.0
 * on paraphrases by one question in ten (hit@1 0.70 against 0.60) and tied on keywords (0.85). One question is
 * within noise for a 30-question set, so the weight stays at 1 until a larger eval shows a real gap.
 */
const LEXICAL_WEIGHT = 1

/**
 * An OR query over the meaningful words, so a long posting matches chunks that share any of them. Postgres indexes
 * "C++", "C#", and "C" all as "c", so a one-letter word is kept when it was written with + or #; a bare letter is noise.
 */
export function orQuery(text: string) {
  const words = [
    ...new Set(
      tokenize(text).flatMap((t) =>
        t
          .split(/[^a-z0-9]+/)
          .filter((w) => w.length > 1 || (w && /^[a-z][+#]/.test(t)))
      )
    ),
  ]
  return words.slice(0, 80).join(" | ") || "zzznomatch"
}

type RetrievalMode = "hybrid" | "dense" | "lexical"

export const retrievalStore = {
  /**
   * Hybrid retrieval in one query: HNSW cosine search and weighted full-text search each rank a candidate
   * pool, and reciprocal rank fusion merges them, so a chunk only one retriever finds still surfaces.
   */
  async search(
    vector: number[],
    text: string,
    topK: number,
    {
      mode = "hybrid",
      lexicalWeight = LEXICAL_WEIGHT,
      excludeKinds = [],
    }: {
      mode?: RetrievalMode
      lexicalWeight?: number
      excludeKinds?: readonly ChunkKind[]
    } = {}
  ): Promise<RetrievalHit[]> {
    const pool = Math.max(topK * 4, 20)
    const rows = await query<{
      chunk_id: string
      dense_rank: string | null
      lexical_rank: string | null
      dense_score: number
      lexical_score: number
      fused: number
    }>(
      `with dense as (
         select id, 1 - (embedding <=> $1::vector) as score,
                row_number() over (order by embedding <=> $1::vector) as rank
         from chunks where status <> 'retired' and kind <> all($8) order by embedding <=> $1::vector limit $3
       ), lexical as (
         select id, ts_rank_cd(tsv, q, 32) as score,
                row_number() over (order by ts_rank_cd(tsv, q, 32) desc) as rank
         from chunks, to_tsquery('english', $2) q
         where tsv @@ q and status <> 'retired' and kind <> all($8) order by score desc limit $3
       )
       select coalesce(d.id, l.id) as chunk_id, d.rank as dense_rank, l.rank as lexical_rank,
              coalesce(d.score, 0)::float8 as dense_score, coalesce(l.score, 0)::float8 as lexical_score,
              (case when $5 <> 'lexical' then coalesce(1.0 / ($6 + d.rank), 0) else 0 end +
               case when $5 <> 'dense' then $7 * coalesce(1.0 / ($6 + l.rank), 0) else 0 end)::float8 as fused
       from dense d full outer join lexical l on d.id = l.id
       order by fused desc, dense_score desc
       limit $4`,
      [
        toVector(vector),
        orQuery(text),
        pool,
        topK,
        mode,
        RRF_K,
        mode === "lexical" ? 1 : lexicalWeight,
        excludeKinds,
      ]
    )
    return rows
      .filter((r) => r.fused > 0)
      .map((r) => ({
        chunkId: r.chunk_id,
        denseRank: r.dense_rank === null ? null : Number(r.dense_rank),
        lexicalRank: r.lexical_rank === null ? null : Number(r.lexical_rank),
        denseScore: r.dense_score,
        lexicalScore: r.lexical_score,
        fused: r.fused,
      }))
  },
}
