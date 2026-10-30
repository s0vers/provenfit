// The free half of the search eval: every job source except web search, for the gold profile's titles, on the
// frozen database, with board responses replayed from the eval's recording. No model is called. It reports the gold
// postings fetched, per source and in all, the postings fetched, and the fetch's wall time. Responses not yet
// recorded (a page the code newly reads, a description) are fetched live and added to the recording.
// It restores .audit/search-eval/snapshot.dump into its own database, provenfit_fetch, so it can run beside run.mjs,
// inside the Postgres container --container names. Name a scratch pgvector container, not the one holding your data.
// --new-boards first reads the boards data/ats-boards lists and the snapshot lacks, and only those, to measure what
// a grown board list adds.
// Usage: node --import ./scripts/ts-register.mjs scripts/search-eval/fetch.mjs <label> --container <container> --port <its port> [--new-boards]
import { execFileSync } from "node:child_process"
import { appendFile, readFile, writeFile } from "node:fs/promises"
import { parseArgs } from "node:util"

const {
  values: { container, port, "new-boards": newBoards },
  positionals: [label],
} = parseArgs({
  allowPositionals: true,
  options: {
    container: { type: "string" },
    port: { type: "string" },
    "new-boards": { type: "boolean", default: false },
  },
})
if (!label) throw new Error("Pass a label for this measurement")
if (!container || !port)
  throw new Error("Name a scratch Postgres container and its published port: --container <container> --port <port>.")

const DIR = ".audit/search-eval"
const DB = "provenfit_fetch"
const psql = (args) => execFileSync("docker", ["exec", container, ...args], { stdio: "pipe" }).toString()
execFileSync("docker", ["cp", `${DIR}/snapshot.dump`, `${container}:/tmp/search-fetch.dump`])
psql(["dropdb", "-U", "provenfit", "--if-exists", "--force", DB])
psql(["createdb", "-U", "provenfit", DB])
psql(["pg_restore", "-U", "provenfit", "-d", DB, "--no-owner", "/tmp/search-fetch.dump"])
process.env.DATABASE_URL = `postgres://provenfit:provenfit@localhost:${port}/${DB}`

const BOARD_APIS = /^https:\/\/(remotive\.com\/api|himalayas\.app\/jobs\/api|jobicy\.com\/api|remoteok\.com\/api|www\.arbeitnow\.com\/api|api\.bdjobs\.com|gateway\.bdjobs\.com|boards-api\.greenhouse\.io|api\.lever\.co|api\.ashbyhq\.com)/
const HTTP_CACHE = `${DIR}/http-cache.json`
const cache = JSON.parse(await readFile(HTTP_CACHE, "utf8").catch(() => "{}"))
const http = { replayed: 0, live: 0 }
const liveFetch = globalThis.fetch
globalThis.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input.url
  if (!BOARD_APIS.test(url)) return liveFetch(input, init)
  if (cache[url]) {
    http.replayed++
    return new Response(cache[url].body, { status: cache[url].status, headers: { "content-type": "application/json" } })
  }
  http.live++
  const response = await liveFetch(input, init)
  const body = await response.text()
  if (response.ok) cache[url] = { status: response.status, body }
  return new Response(body, { status: response.status, headers: response.headers })
}

const { query } = await import("../../lib/db.ts")
const { sourceIds } = await import("../../lib/domain.ts")
const { homeFrom } = await import("../../lib/eligibility.ts")
const { searchTitles } = await import("../../lib/jobs/search-plan.ts")
const { jobSources } = await import("../../lib/jobs/sources.ts")
const { currentKnowledgeBase } = await import("../../lib/knowledge.ts")
const { sameJob } = await import("./identity.mjs")

const gold = JSON.parse(await readFile(`${DIR}/gold.json`, "utf8")).postings.filter((g) => g.inGold)
const isGold = (g, j) => [g, ...(g.aliases ?? [])].some((a) => sameJob(a, j))
const SOURCES = sourceIds.filter((s) => s !== "web")
const criteria = { query: "", location: "", remoteOnly: false, minScore: 70, sources: SOURCES, includeSeen: true, onlyEligible: true }

const kb = await currentKnowledgeBase()
const home = homeFrom(kb.profile, kb.preferences)
const [{ plan }] = await query("select plan from search_plan")
const titles = searchTitles(criteria, plan)
let refresh = null
if (newBoards) {
  // The snapshot's boards count as just read, so the refresh reads only the boards it adds from the list.
  await query("update ats_boards set checked_at = now() where checked_at is not null")
  const { refreshBoards } = await import("../../lib/jobs/ats.ts")
  refresh = await refreshBoards()
  console.log(`New boards: ${refresh.checked} read, ${refresh.failed} failed, ${refresh.postings} postings, ${(refresh.ms / 1000).toFixed(1)} s`)
}
const [{ boards }] = await query("select count(*)::int as boards from ats_boards")

const started = performance.now()
const perSource = Object.fromEntries(
  await Promise.all(
    SOURCES.map(async (s) => {
      const t = performance.now()
      try {
        const jobs = await jobSources[s].fetch({ criteria, titles, home })
        return [s, { jobs, seconds: (performance.now() - t) / 1000 }]
      } catch (error) {
        return [s, { jobs: [], seconds: (performance.now() - t) / 1000, error: error.message }]
      }
    })
  )
)
const seconds = (performance.now() - started) / 1000
await writeFile(HTTP_CACHE, JSON.stringify(cache))

const all = Object.values(perSource).flatMap((r) => r.jobs)
const goldFound = gold.filter((g) => all.some((j) => isGold(g, j)))
const row = {
  label,
  at: new Date().toISOString(),
  boards,
  refresh,
  gold: gold.length,
  goldFetched: goldFound.length,
  fetched: all.length,
  seconds,
  http,
  perSource: Object.fromEntries(
    Object.entries(perSource).map(([s, r]) => [
      s,
      { raw: r.jobs.length, gold: gold.filter((g) => r.jobs.some((j) => isGold(g, j))).length, seconds: r.seconds, error: r.error },
    ])
  ),
  lostGold: gold.filter((g) => !goldFound.includes(g)).map((g) => g.key),
}
await appendFile(`${DIR}/fetch-runs.jsonl`, JSON.stringify(row) + "\n")
console.log(`${label}: gold ${row.goldFetched}/${row.gold}, ${row.fetched} postings, ${seconds.toFixed(1)} s, ${boards} boards, ${http.live} live requests`)
for (const [s, r] of Object.entries(row.perSource))
  console.log(`  ${s.padEnd(10)} ${String(r.raw).padStart(5)} postings, gold ${r.gold}, ${r.seconds.toFixed(1)} s${r.error ? `, failed: ${r.error}` : ""}`)
process.exit(0)
