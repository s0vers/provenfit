import "server-only"

import { createHash } from "node:crypto"

import type { JobPosting } from "@/lib/domain"
import { embed } from "@/lib/embeddings"
import { jobText } from "@/lib/rag/retrieve"
import { store } from "@/lib/store"

const contentHash = (job: JobPosting) =>
  createHash("sha256").update(jobText(job)).digest("hex").slice(0, 32)

/** Embeds only postings whose text has not been embedded before; the rest come from Postgres. */
export async function embedPostings(jobs: JobPosting[]) {
  const hashes = jobs.map(contentHash)
  const cached = await store.cachedEmbeddings(hashes)
  const missing = jobs
    .map((job, i) => ({ job, i }))
    .filter(({ i }) => !cached.has(hashes[i]))
  const fresh = missing.length
    ? await embed(
        missing.map(({ job }) => jobText(job)),
        "RETRIEVAL_QUERY"
      )
    : []
  const vectors = hashes.map((h) => cached.get(h))
  missing.forEach(({ i }, k) => (vectors[i] = fresh[k]))
  const postings = jobs.map((job, i) => ({
    job,
    hash: hashes[i],
    vector: vectors[i]!,
  }))
  await store.savePostings(postings)
  return { postings, cachedCount: jobs.length - missing.length }
}
