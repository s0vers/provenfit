// Cost and agreement of posting reviews. Runs the app's own judge() on fixed postings with the pipeline's
// batching (one review alone to write the cache, then four at a time), prices its calls from llm_calls, and
// records each score and requirement verdict so a cheaper route can be compared with the baseline per posting.
// The postings are the six that scored highest in an earlier search run of your own; pass that run's id.
// Usage: node --env-file=.env --import ./scripts/ts-register.mjs scripts/eval-judge.mjs <label> --run <runId> [--baseline <label>]
import { appendFile, mkdir, readFile } from "node:fs/promises"
import { parseArgs } from "node:util"

import { query } from "../lib/db.ts"
import { currentKnowledgeBase } from "../lib/knowledge.ts"
import { judge } from "../lib/match.ts"
import { costUsd } from "../lib/pricing.ts"

const {
  values: { run: sourceRun, baseline: baselineLabel },
  positionals: [label],
} = parseArgs({ allowPositionals: true, options: { run: { type: "string" }, baseline: { type: "string" } } })
if (!label || !sourceRun) throw new Error("Pass a label for this measurement and --run <id of an earlier search run>")
const runId = `eval-judge-${label}-${Date.now().toString(36)}`

const kb = await currentKnowledgeBase()
const [source] = await query("select doc from runs where id = $1", [sourceRun])
if (!source) throw new Error(`No search run ${sourceRun}`)
const run = source.doc
const POSTINGS = Object.entries(run.judged)
  .sort((a, b) => b[1].score - a[1].score)
  .slice(0, 6)
  .map(([jobId]) => jobId)
if (!POSTINGS.length) throw new Error(`Run ${sourceRun} reviewed no postings`)
const vectors = new Map(
  (await query("select id, embedding::text as embedding from jobs where id = any($1)", [POSTINGS])).map((r) => [r.id, JSON.parse(r.embedding)])
)
const jobs = POSTINGS.map((id) => run.jobs.find((j) => j.id === id))

const results = new Map()
let errors = 0
const review = async (job) => {
  try {
    results.set(job.id, await judge(kb, job, vectors.get(job.id), runId))
  } catch (error) {
    errors++
    console.log(`${job.id} failed: ${error.message}`)
  }
}
const started = performance.now()
await review(jobs[0])
for (let i = 1; i < jobs.length; i += 4) await Promise.all(jobs.slice(i, i + 4).map(review))
const seconds = (performance.now() - started) / 1000

// traceAttempt writes without awaiting; give the inserts a moment to land before reading them back.
await new Promise((r) => setTimeout(r, 1500))
const calls = await query(
  "select purpose, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, web_searches from llm_calls where run_id = $1",
  [runId]
)
const cost = (purpose) =>
  calls
    .filter((c) => c.purpose === purpose)
    .reduce(
      (s, c) =>
        s +
        costUsd(c.model, {
          inputTokens: c.input_tokens,
          outputTokens: c.output_tokens,
          cacheReadTokens: c.cache_read_tokens,
          cacheWriteTokens: c.cache_write_tokens,
          webSearches: c.web_searches,
        }),
      0
    )

const rows = jobs.map((job) => {
  const j = results.get(job.id)
  return {
    jobId: job.id,
    score: j?.score ?? null,
    verdict: j?.verdict ?? null,
    statuses: j ? Object.fromEntries(j.requirements.map((r) => [r.ref || r.requirement, r.status])) : null,
  }
})

let agreement = null
if (baselineLabel) {
  const lines = (await readFile(".audit/hillclimb/judge-eval.jsonl", "utf8")).trim().split("\n").map((l) => JSON.parse(l))
  const baselines = lines.filter((l) => l.label === baselineLabel || l.label.startsWith(`${baselineLabel}-`))
  const mean = (id) => {
    const scores = baselines.map((b) => b.rows.find((r) => r.jobId === id)?.score).filter((s) => s != null)
    return scores.reduce((a, b) => a + b, 0) / scores.length
  }
  const diffs = rows.filter((r) => r.score != null).map((r) => Math.abs(r.score - mean(r.jobId)))
  agreement = {
    baseline: baselineLabel,
    meanAbsDiff: diffs.reduce((a, b) => a + b, 0) / diffs.length,
    maxAbsDiff: Math.max(...diffs),
    thresholdFlips: rows.filter((r) => r.score != null && r.score >= 70 !== mean(r.jobId) >= 70).length,
  }
}

const summary = {
  label,
  at: new Date().toISOString(),
  reviewed: results.size,
  errors,
  judgeCost: cost("judge"),
  requirementsCost: cost("extract-requirements"),
  perReview: cost("judge") / Math.max(results.size, 1),
  seconds,
  models: [...new Set(calls.map((c) => c.model))],
  agreement,
  rows,
}
await mkdir(".audit/hillclimb", { recursive: true })
await appendFile(".audit/hillclimb/judge-eval.jsonl", `${JSON.stringify(summary)}\n`)
for (const r of rows) console.log(`${r.jobId.split("/").at(-3)} ${r.score} ${r.verdict}`)
console.log(
  `${label}: reviewed ${summary.reviewed}/${jobs.length}, errors ${errors}, judge $${summary.judgeCost.toFixed(4)} ($${summary.perReview.toFixed(4)} each), ${seconds.toFixed(0)}s, ${summary.models.join(",")}` +
    (agreement ? `, mean |diff| ${agreement.meanAbsDiff.toFixed(1)}, max ${agreement.maxAbsDiff}, threshold flips ${agreement.thresholdFlips}` : "")
)
process.exit(0)
