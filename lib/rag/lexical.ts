const STOPWORDS = new Set(
  "a an and are as at be by for from has have in is it its of on or our that the their this to we with you your will who what work working team role years year experience".split(
    " "
  )
)

export function tokenize(text: string): string[] {
  return (
    text.toLowerCase().match(/[a-z0-9][a-z0-9+#.]*[a-z0-9+#]|[a-z0-9]/g) ?? []
  ).filter((t) => !STOPWORDS.has(t))
}

/**
 * Role words postings spell several ways, each with the one form BM25 compares. The first four are the spellings
 * title matching unifies (`SPELLINGS` in lib/jobs/search-plan.ts, issue #54); the abbreviations are the common
 * ones in job titles. Developer and engineer are one word there, so they are one word here.
 */
const SPELLINGS: [pattern: RegExp, word: string][] = [
  [/\bfull[\s-]*stack\b/g, "fullstack"],
  [/\bfront[\s-]*end\b/g, "frontend"],
  [/\bback[\s-]*end\b/g, "backend"],
  [/\b(developer|dev|eng)\b/g, "engineer"],
  [/\bsr\b/g, "senior"],
]

/** `tokenize`, with each role word in its one spelling. Postgres full-text search reads the plain tokens. */
export function terms(text: string): string[] {
  let unified = text.toLowerCase()
  for (const [pattern, word] of SPELLINGS)
    unified = unified.replace(pattern, word)
  return tokenize(unified)
}

/** Okapi BM25 over a fixed corpus, with spellings unified the same way in the documents and the query. */
export function bm25(documents: string[], { k1 = 1.2, b = 0.75 } = {}) {
  const docs = documents.map(terms)
  const avgLength =
    docs.reduce((sum, d) => sum + d.length, 0) / Math.max(docs.length, 1)
  const docFreq = new Map<string, number>()
  const termFreqs = docs.map((tokens) => {
    const tf = new Map<string, number>()
    for (const t of tokens) tf.set(t, (tf.get(t) ?? 0) + 1)
    for (const t of tf.keys()) docFreq.set(t, (docFreq.get(t) ?? 0) + 1)
    return tf
  })

  return function score(query: string | string[]): number[] {
    const wanted = [
      ...new Set(Array.isArray(query) ? query.flatMap(terms) : terms(query)),
    ]
    return termFreqs.map((tf, i) => {
      let total = 0
      for (const term of wanted) {
        const f = tf.get(term)
        if (!f) continue
        const n = docFreq.get(term) ?? 0
        const idf = Math.log(1 + (docs.length - n + 0.5) / (n + 0.5))
        total +=
          (idf * f * (k1 + 1)) /
          (f + k1 * (1 - b + (b * docs[i].length) / avgLength))
      }
      return total
    })
  }
}
