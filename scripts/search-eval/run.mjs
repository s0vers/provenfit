// The search eval. Restores a frozen copy of the database, replays recorded job-board responses, runs the app's
// real search (fit reviews on, documents off), and scores the result against the hand-checked postings in gold.json.
// The ground truth is built once per profile, all under .audit/search-eval: build-pool, screen-pool, label-web-pool
// for postings found by hand, review-gold, your decisions in gold-decisions.json, finalize-gold, then a snapshot:
//   docker exec provenfit-db-1 pg_dump -U provenfit -d provenfit -Fc -f /tmp/s.dump && docker cp provenfit-db-1:/tmp/s.dump .audit/search-eval/snapshot.dump
// Without .audit/search-eval/gold.json, or with --fixture, it runs on the fictional fixture profile instead
// (fixture.mjs): no snapshot, every board answered from scripts/fixtures/search-eval, the web source left out, and
// precision read from hand labels. --back-to-back runs two searches per trial with seen-memory on, as the app does,
// and counts the gold the first search fetched without reviewing that the second one still ranks. --repeat runs the
// same search twice per trial with seen jobs shown, so the second one is served the reviews the first one stored.
// --funnel '{"review":{"min":16,"max":16}}' overrides the funnel settings in lib/funnel.ts for this measurement.
// Usage: node --env-file=.env --import ./scripts/ts-register.mjs scripts/search-eval/run.mjs <label> [trials] [--fixture] [--back-to-back] [--repeat] [--funnel <json>]
// then node scripts/search-eval/report.mjs <label> [label...]
import { execFileSync } from "node:child_process"
import { existsSync } from "node:fs"
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises"
import { parseArgs } from "node:util"

const {
  values: { fixture: forceFixture, "back-to-back": backToBack, repeat, funnel: funnelArg },
  positionals: [label, trialArg],
} = parseArgs({
  allowPositionals: true,
  options: {
    fixture: { type: "boolean", default: false },
    "back-to-back": { type: "boolean", default: false },
    repeat: { type: "boolean", default: false },
    funnel: { type: "string" },
  },
})
if (!label) throw new Error("Pass a label for this measurement")
const trials = Number(trialArg ?? 3)

const DIR = ".audit/search-eval"
const FIXTURE = forceFixture || !existsSync(`${DIR}/gold.json`)
if (FIXTURE) console.log(`Using the fictional fixture profile${forceFixture ? "" : `: ${DIR}/gold.json is missing`}.`)
const CONTAINER = "provenfit-db-1"
const EVAL_DB = "provenfit_eval"
process.env.DATABASE_URL = `postgres://provenfit:provenfit@localhost:7587/${EVAL_DB}`

const fixture = FIXTURE ? await import("./fixture.mjs") : null
const psql = (args) => execFileSync("docker", ["exec", CONTAINER, ...args], { stdio: "pipe" }).toString()
if (!FIXTURE) execFileSync("docker", ["cp", `${DIR}/snapshot.dump`, `${CONTAINER}:/tmp/search-eval.dump`])
async function restoreSnapshot() {
  // Dropping the database kills the pool's connections, so the app's pool is closed and reopens on next use, and
  // the schema is applied again.
  await globalThis.provenfitPool?.end()
  globalThis.provenfitPool = undefined
  globalThis.provenfitSchema = undefined
  psql(["dropdb", "-U", "provenfit", "--if-exists", "--force", EVAL_DB])
  psql(["createdb", "-U", "provenfit", EVAL_DB])
  if (FIXTURE) return fixture.loadFixture(query, EMBEDDING_DIMENSIONS)
  psql(["pg_restore", "-U", "provenfit", "-d", EVAL_DB, "--no-owner", "/tmp/search-eval.dump"])
}

// Board APIs answer differently by the hour, so the first trial records each response and later runs replay it.
const BOARD_APIS = /^https:\/\/(remotive\.com\/api|himalayas\.app\/jobs\/api|jobicy\.com\/api|remoteok\.com\/api|www\.arbeitnow\.com\/api|api\.bdjobs\.com|gateway\.bdjobs\.com|boards-api\.greenhouse\.io|api\.lever\.co|api\.ashbyhq\.com)/
const HTTP_CACHE = `${DIR}/http-cache.json`
const cache = FIXTURE ? {} : JSON.parse(await readFile(HTTP_CACHE, "utf8").catch(() => "{}"))
const http = { replayed: 0, recorded: 0 }
const liveFetch = globalThis.fetch
globalThis.fetch = async (input, init) => {
  const url = typeof input === "string" ? input : input.url
  if (!BOARD_APIS.test(url)) return liveFetch(input, init)
  if (FIXTURE) {
    http.replayed++
    return fixture.fixtureResponse(url)
  }
  if (cache[url]) {
    http.replayed++
    return new Response(cache[url].body, { status: cache[url].status, headers: { "content-type": "application/json" } })
  }
  const response = await liveFetch(input, init)
  const body = await response.text()
  if (response.ok) {
    cache[url] = { status: response.status, body }
    http.recorded++
  }
  return new Response(body, { status: response.status, headers: response.headers })
}

const { query } = await import("../../lib/db.ts")
const { EMBEDDING_DIMENSIONS } = await import("../../lib/embedding-config.ts")
const { jobSources } = await import("../../lib/jobs/sources.ts")
const { runSearch } = await import("../../lib/pipeline.ts")
const { FUNNEL } = await import("../../lib/funnel.ts")
const { orderedJobs } = await import("../../lib/run-state.ts")
for (const [key, value] of Object.entries(funnelArg ? JSON.parse(funnelArg) : {}))
  FUNNEL[key] = typeof value === "object" ? { ...FUNNEL[key], ...value } : value
const { costUsd } = await import("../../lib/pricing.ts")
const { currentKnowledgeBase } = await import("../../lib/knowledge.ts")
const { sameJob, jobKey, urlKey } = await import("./identity.mjs")
const { judgePostings, readLabels, appendLabels } = await import("./rubric.mjs")

const gold = FIXTURE ? fixture.fixtureGold : JSON.parse(await readFile(`${DIR}/gold.json`, "utf8")).postings.filter((g) => g.inGold)
const { sourceIds } = await import("../../lib/domain.ts")
// Web search reads the live web, which no recording stands in for and no fictional posting is on.
const SOURCES = FIXTURE ? sourceIds.filter((s) => s !== "web") : sourceIds
const criteria = {
  query: "",
  location: "",
  remoteOnly: false,
  minScore: 70,
  maxGenerated: 0,
  sources: SOURCES,
  includeSeen: !backToBack,
  onlyEligible: true,
}

const raw = {}
for (const s of SOURCES) {
  const fetch = jobSources[s].fetch
  jobSources[s].fetch = async (search) => {
    const started = performance.now()
    try {
      const jobs = await fetch(search)
      raw[s] = { jobs, seconds: (performance.now() - started) / 1000 }
      return jobs
    } catch (error) {
      raw[s] = { jobs: [], seconds: (performance.now() - started) / 1000, error: error.message }
      throw error
    }
  }
}

const isGold = (g, j) => [g, ...(g.aliases ?? [])].some((a) => sameJob(a, j))
const found = (jobs) => gold.filter((g) => jobs.some((j) => isGold(g, j)))
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null
}

async function labelTop(kb, jobs) {
  if (FIXTURE) return jobs.map((j) => fixture.fixtureLabels.get(jobKey(j)) ?? null)
  const labels = await readLabels()
  const missing = jobs.filter((j) => !labels.has(jobKey(j)))
  if (missing.length) {
    const judged = await judgePostings(kb, missing, { purpose: "judge", runId: `eval-label-${label}` })
    const rows = missing
      .filter((j) => judged.has(j.id))
      .map((j) => ({ key: jobKey(j), url: urlKey(j.url), id: j.id, title: j.title, company: j.company, ...judged.get(j.id), judgedAt: new Date().toISOString(), auto: true }))
    await appendLabels(rows)
    for (const r of rows) labels.set(r.key, r)
  }
  return jobs.map((j) => labels.get(jobKey(j))?.label ?? null)
}

/** One search through the app, scored against the gold. */
async function search(kb, trial, pass) {
  for (const k of Object.keys(raw)) delete raw[k]
  const [{ now: dbStart }] = await query("select now()")
  const started = performance.now()
  const stages = {}
  let runId
  let rankedAt
  for await (const event of runSearch(criteria)) {
    const at = (performance.now() - started) / 1000
    if (event.type === "run") runId = event.runId
    if (event.type === "stage") {
      stages[event.stage] ??= { start: at }
      if (event.status !== "running") stages[event.stage].end = at
    }
    if (event.type === "reranked" || (event.type === "stage" && event.stage === "rerank" && event.status === "skipped")) rankedAt = at
    if (event.type === "error") throw new Error(event.message)
  }
  const seconds = (performance.now() - started) / 1000
  const [{ doc: run }] = await query("select doc from runs where id = $1", [runId])
  const byId = new Map(run.jobs.map((j) => [j.id, j]))
  const ranked = run.ranked.map((r) => byId.get(r.jobId))
  const embedded = (await query("select posting from jobs where fetched_at >= $1", [dbStart])).map((r) => r.posting)
  const top25 = ranked.slice(0, 25)
  const top10 = ranked.slice(0, 10)
  const topLabels = await labelTop(kb, top10)
  const calls = await query("select purpose, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, web_searches, latency_ms from llm_calls where run_id = $1", [runId])
  const costBy = {}
  for (const c of calls)
    costBy[c.purpose] =
      (costBy[c.purpose] ?? 0) +
      costUsd(c.model, {
        inputTokens: c.input_tokens,
        outputTokens: c.output_tokens,
        cacheReadTokens: c.cache_read_tokens,
        cacheWriteTokens: c.cache_write_tokens,
        webSearches: c.web_searches,
      })
  const allRaw = Object.values(raw).flatMap((r) => r.jobs)
  const result = {
    label,
    trial,
    ...((backToBack || repeat) && { pass }),
    ...(FIXTURE && { fixture: true }),
    at: new Date().toISOString(),
    gold: gold.length,
    perSource: Object.fromEntries(
      SOURCES.map((s) => [
        s,
        {
          raw: raw[s]?.jobs.length ?? 0,
          goldFound: found(raw[s]?.jobs ?? []).map((g) => g.key),
          inTop10: top10.filter((j) => j.source === s).length,
          goodInTop10: top10.filter((j, i) => j.source === s && topLabels[i] === 2).length,
          seconds: raw[s]?.seconds ?? null,
          error: raw[s]?.error,
        },
      ])
    ),
    funnel: { ...FUNNEL },
    recall: {
      fetched: found(allRaw).length / gold.length,
      embedded: found(embedded).length / gold.length,
      listed: found(ranked).length / gold.length,
      top25: found(top25).length / gold.length,
      // In the order the page shows the list: reviewed postings first, by fit.
      top25Shown: found(orderedJobs({ jobs: ranked, ranked: run.ranked, judged: run.judged }).slice(0, 25)).length / gold.length,
      top10: found(top10).length / gold.length,
    },
    precision10: {
      good: topLabels.filter((l) => l === 2).length / Math.max(top10.length, 1),
      acceptable: topLabels.filter((l) => l >= 1).length / Math.max(top10.length, 1),
      unlabeled: topLabels.filter((l) => l === null).length,
    },
    cost: { total: Object.values(costBy).reduce((a, b) => a + b, 0), search: (costBy["web-search-jobs"] ?? 0) + (costBy.rerank ?? 0) + (costBy["search-plan"] ?? 0), byPurpose: costBy },
    seconds: { toRanked: rankedAt, total: seconds, stages },
    http: { ...http },
    top10: top10.map((j, i) => `${topLabels[i] ?? "?"} ${j.source} | ${j.title} @ ${j.company} | ${j.location}`),
    lostGold: gold.filter((g) => !top25.some((j) => isGold(g, j))).map((g) => g.key),
    listed: ranked.length,
    judgeCalls: calls.filter((c) => c.purpose === "judge").length,
    reviewed: Object.keys(run.judged).length,
    // How far down the list the review reached: the list position of the last posting reviewed, from 1.
    deepestReviewed: Math.max(0, ...ranked.map((j, i) => (run.judged[j.id] ? i + 1 : 0))),
    hiddenSeen: run.hiddenSeen ?? 0,
  }
  const reviewed = ranked.filter((j) => run.judged[j.id])
  // What seen-memory may hide from the next search before anyone has looked at it.
  const unreviewed = found(allRaw).filter((g) => !reviewed.some((j) => isGold(g, j)))
  return { result, ranked, unreviewed }
}

async function record(result) {
  await mkdir(DIR, { recursive: true })
  await appendFile(`${DIR}/runs.jsonl`, JSON.stringify(result) + "\n")
  if (!FIXTURE) await writeFile(HTTP_CACHE, JSON.stringify(cache))
  const b = result.backToBack
  console.log(
    `${label}${result.fixture ? " (fixture)" : ""} #${result.trial}${result.pass ? `.${result.pass}` : ""}: recall fetched ${result.recall.fetched.toFixed(2)} listed ${result.recall.listed.toFixed(2)} top25 ${result.recall.top25.toFixed(2)} (as shown ${result.recall.top25Shown.toFixed(2)}) top10 ${result.recall.top10.toFixed(2)} | P@10 good ${result.precision10.good.toFixed(1)} ok ${result.precision10.acceptable.toFixed(1)} | $${result.cost.total.toFixed(3)} (search $${result.cost.search.toFixed(3)}) | ${result.seconds.toRanked?.toFixed(0)}s to ranked, ${result.seconds.total.toFixed(0)}s total | ${result.judgeCalls} judge calls, ${result.reviewed} reviewed to #${result.deepestReviewed} of ${result.listed} listed${b ? ` | ${result.hiddenSeen} seen hidden, gold fetched unreviewed by the first search ${b.unreviewedFirst.length}, ranked again ${b.rankedAgain.length}` : ""}`
  )
}

const results = []
for (let t = 0; t < trials; t++) {
  await restoreSnapshot()
  const kb = await currentKnowledgeBase()
  const first = await search(kb, t, 1)
  if (repeat) {
    await record(first.result)
    const { result } = await search(kb, t, 2)
    results.push(result)
    await record(result)
    continue
  }
  if (!backToBack) {
    results.push(first.result)
    await record(first.result)
    continue
  }
  await record(first.result)
  const { result } = await search(kb, t, 2)
  result.backToBack = {
    unreviewedFirst: first.unreviewed.map((g) => g.key),
    rankedAgain: first.unreviewed.filter((g) => result.lostGold.indexOf(g.key) === -1).map((g) => g.key),
  }
  results.push(result)
  await record(result)
}

const m = (f) => median(results.map(f))
console.log(
  `${label}${FIXTURE ? " (fixture)" : ""}${backToBack ? ", second searches" : ""} median of ${trials}: recall top25 ${m((r) => r.recall.top25).toFixed(2)} top10 ${m((r) => r.recall.top10).toFixed(2)} fetched ${m((r) => r.recall.fetched).toFixed(2)} | P@10 good ${m((r) => r.precision10.good).toFixed(2)} | $${m((r) => r.cost.total).toFixed(3)} | ${m((r) => r.seconds.toRanked).toFixed(0)}s to ranked${backToBack ? ` | ranked again ${m((r) => r.backToBack.rankedAgain.length)} of ${m((r) => r.backToBack.unreviewedFirst.length)} unreviewed` : ""}`
)
process.exit(0)
