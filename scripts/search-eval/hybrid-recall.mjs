// The free part of the search eval: no model is called. Restores the snapshot, replays the recorded board responses
// (a board URL with no recording answers 404), takes the stored search plan, and runs the search as far as the
// hybrid ranking on local embeddings. Prints the gold fetched, kept by prepareJobs, in the rerank window, and in
// the top 25. The web source and the link checks are left out, since both read the live web.
// Usage: node --import ./scripts/ts-register.mjs scripts/search-eval/hybrid-recall.mjs [--db <container>] [--port <port>]
import { execFileSync } from "node:child_process"
import { readFile } from "node:fs/promises"
import { parseArgs } from "node:util"

const {
  values: { db: CONTAINER, port },
} = parseArgs({
  options: {
    db: { type: "string", default: "provenfit-db-1" },
    port: { type: "string", default: "7587" },
  },
})
const DIR = ".audit/search-eval"
const EVAL_DB = "provenfit_eval"
process.env.DATABASE_URL = `postgres://provenfit:provenfit@localhost:${port}/${EVAL_DB}`
for (const key of ["ANTHROPIC_API_KEY", "GEMINI_API_KEY", "OPENAI_API_KEY", "AI_BASE_URL"]) delete process.env[key]

const psql = (args) => execFileSync("docker", ["exec", CONTAINER, ...args], { stdio: "pipe" }).toString()
execFileSync("docker", ["cp", `${DIR}/snapshot.dump`, `${CONTAINER}:/tmp/search-eval.dump`])
psql(["dropdb", "-U", "provenfit", "--if-exists", "--force", EVAL_DB])
psql(["createdb", "-U", "provenfit", EVAL_DB])
psql(["pg_restore", "-U", "provenfit", "-d", EVAL_DB, "--no-owner", "/tmp/search-eval.dump"])

const cache = JSON.parse(await readFile(`${DIR}/http-cache.json`, "utf8"))
const replay = { hit: 0, miss: 0 }
globalThis.fetch = async (input) => {
  const url = typeof input === "string" ? input : input.url
  if (!cache[url]) {
    replay.miss++
    return new Response("not recorded", { status: 404 })
  }
  replay.hit++
  return new Response(cache[url].body, { status: cache[url].status, headers: { "content-type": "application/json" } })
}

const { jobSources } = await import("../../lib/jobs/sources.ts")
const { basePlan, searchTitles, storedPlan } = await import("../../lib/jobs/search-plan.ts")
const { homeFrom } = await import("../../lib/eligibility.ts")
const { currentKnowledgeBase } = await import("../../lib/knowledge.ts")
const { embedPostings, prepareJobs } = await import("../../lib/pipeline.ts")
const { rankJobs } = await import("../../lib/rag/retrieve.ts")
const { FUNNEL, funnelCaps } = await import("../../lib/funnel.ts")
const { store } = await import("../../lib/store.ts")
const { sourceIds } = await import("../../lib/domain.ts")
const { sameJob } = await import("./identity.mjs")

const gold = JSON.parse(await readFile(`${DIR}/gold.json`, "utf8")).postings.filter((g) => g.inGold)
const isGold = (g, j) => [g, ...(g.aliases ?? [])].some((a) => sameJob(a, j))
const found = (jobs) => gold.filter((g) => jobs.some((j) => isGold(g, j))).length

const kb = await currentKnowledgeBase()
const stored = await storedPlan(kb)
const SOURCES = sourceIds.filter((s) => s !== "web")
const criteria = { query: "", location: "", remoteOnly: false, minScore: 70, sources: SOURCES, includeSeen: true, onlyEligible: true }
const titles = searchTitles(criteria, stored ?? basePlan(kb))
const home = homeFrom(kb.profile, kb.preferences)
const fetched = (
  await Promise.all(SOURCES.map((s) => jobSources[s].fetch({ criteria, titles, home, runId: "hybrid-recall" }).catch(() => [])))
).flat()
const { jobs, nonJobs } = prepareJobs(fetched, criteria, titles, home)
const { postings } = await embedPostings(jobs)
const decided = await store.decidedBefore(postings)
const candidates = postings.filter((_, i) => !decided.has(i))
const ranked = rankJobs(
  kb,
  candidates.map((c) => c.job),
  candidates.map((c) => c.vector),
  await store.verdictFeedback()
)
const byId = new Map(candidates.map((c) => [c.job.id, c.job]))
const order = ranked.map((r) => byId.get(r.jobId))
const window = funnelCaps(candidates.length).rerank
console.log(
  JSON.stringify({
    gold: gold.length,
    plan: stored ? "stored" : "base",
    titles: titles.length,
    replay,
    fetched: fetched.length,
    nonJobs,
    prepared: jobs.length,
    ranked: candidates.length,
    window,
    goldFetched: found(fetched),
    goldPrepared: found(jobs),
    goldPrepared100: found(jobs.slice(0, 100)),
    goldInWindow: found(order.slice(0, window)),
    goldIn120: found(order.slice(0, FUNNEL.rerank.max)),
    goldTop25: found(order.slice(0, 25)),
  })
)
await globalThis.provenfitPool?.end()
process.exit(0)
