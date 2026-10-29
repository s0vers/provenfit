/**
 * How many postings each stage of a search reads, cheapest first: every eligible posting is hybrid-ranked on local
 * embeddings, the best of those go to one fast-model rerank, and the best of the rerank to the smart-tier review.
 * Nothing below the review is hidden; the rest of the list keeps its retrieval order.
 */
export const FUNNEL = {
  /**
   * Postings embedded and hybrid-ranked. Embedding is local and cached by content, so this is only a ceiling on
   * the first run's embedding time. Daily searches fetch 640 to 714 postings before the eligibility filter.
   */
  ranked: 1000,
  /**
   * The fast-model rerank, a share of the pool between a floor and a ceiling. In the eval pool of 355 eligible
   * postings, the hybrid top 60 held 16 of the gold postings, the top 120 held 19 and the top 180 held 22; 60 was
   * the old window. 120 is read at pools of 343 and up. A rerank call costs about $0.005.
   */
  rerank: {
    /** One rerank call reads this many; 60 stays under its 30 s timeout (p99 19.6 s in llm_calls). Larger windows split into calls run at once. */
    perCall: 60,
    share: 0.35,
    min: 60,
    max: 120,
  },
  /**
   * The smart-tier review, the cost of a search: $0.047 a review in the baseline eval ($0.285 for 6), so 12 is
   * about $0.65 a search, 16 about $0.84 and 20 about $1.03. The maintainer chose 12; raise max to let it grow with
   * the pool. Stored reviews take no slot, so later searches spend the 12 further down the list.
   */
  review: {
    share: 0.04,
    min: 12,
    max: 12,
  },
  /** Spare postings checked for being open, to replace those in the rerank window that turn out closed. */
  closedSpares: 10,
  /** The top of the list counted as shown, which later searches hide as seen. Postings below it come back. */
  shown: 25,
}

export type Funnel = typeof FUNNEL

/** The rerank window and review count for a pool of postings left after memory hides what was seen. */
export function funnelCaps(pool: number, funnel: Funnel = FUNNEL) {
  const scaled = (share: number, min: number, max: number) =>
    Math.min(pool, Math.max(min, Math.min(max, Math.round(pool * share))))
  const rerank = scaled(
    funnel.rerank.share,
    funnel.rerank.min,
    funnel.rerank.max
  )
  const review = Math.min(
    rerank,
    scaled(funnel.review.share, funnel.review.min, funnel.review.max)
  )
  return { rerank, review }
}

/**
 * The postings to review, in list order: a posting with a stored review takes no slot, so its slot goes to the next
 * one down the list.
 */
export const reviewSlots = (
  jobIds: string[],
  stored: ReadonlySet<string>,
  slots: number
) => jobIds.filter((id) => !stored.has(id)).slice(0, slots)

/** Splits a ranked list into `calls` interleaved parts, so each call reads the same spread of ranks. */
export function interleave<T>(items: T[], perCall: number): T[][] {
  const calls = Math.max(1, Math.ceil(items.length / perCall))
  return Array.from({ length: calls }, (_, c) =>
    items.filter((_, i) => i % calls === c)
  )
}
