// Where each gold posting the last eval trial embedded landed in the retrieval ranking, with its dense and lexical
// ranks, read from the eval database the last trial left behind.
// Usage: node --env-file=.env --import ./scripts/ts-register.mjs scripts/search-eval/gold-ranks.mjs
import { readFile } from "node:fs/promises"

process.env.DATABASE_URL = "postgres://provenfit:provenfit@localhost:7587/provenfit_eval"
const { query } = await import("../../lib/db.ts")
const { currentKnowledgeBase } = await import("../../lib/knowledge.ts")
const { rankJobs } = await import("../../lib/rag/retrieve.ts")
const { sameJob } = await import("./identity.mjs")

const kb = await currentKnowledgeBase()
const [{ id: runId }] = await query("select id from runs order by created_at desc limit 1")
const rows = await query("select posting, embedding::text as v from jobs where last_run_id = $1 or fetched_at > (select created_at from runs where id = $1)", [runId])
const jobs = rows.map((r) => r.posting)
const ranked = rankJobs(kb, jobs, rows.map((r) => JSON.parse(r.v)))
const gold = JSON.parse(await readFile(".audit/search-eval/gold.json", "utf8")).postings
console.log(`${jobs.length} postings ranked`)
ranked.forEach((r, i) => {
  const job = jobs.find((j) => j.id === r.jobId)
  if (gold.some((g) => [g, ...g.aliases].some((a) => sameJob(a, job))))
    console.log(`#${i + 1} dense ${r.denseRank + 1} lexical ${r.lexicalRank + 1} | ${job.source} | ${job.title} @ ${job.company}`)
})
process.exit(0)
