// Cost and faithfulness of the application writer, against a running server.
// Writes one application for each fixed posting through POST /api/applications, prices the writer's own model
// calls from llm_calls, then fact-checks each final draft with a frozen reference checker that never changes
// with the app, so quality is compared on one scale across experiments. The postings are the four that scored
// highest in an earlier search run of your own; pass that run's id. --postings writes fewer. The reference checker
// always runs on Claude Opus 5.5, whatever provider the app uses, so it needs ANTHROPIC_API_KEY. It also counts, without a model, the
// numbers rewritten bullets left out of the lines they rewrite, and how many rewritten bullets carry a number.
// Per application it records wall time, the summed latency_ms of each model call purpose, the ATS score and the
// ceiling an honest resume could reach (lib/ats.ts), the share of checked passages the app's own claim check
// flagged, whether the application page offers Improve, the input tokens of each purpose read from the prompt
// cache, written to it, and uncached, and whether the score sits at least IMPROVE_GAP points
// below the ceiling. Latency counts only calls traced under the search run's id after the request starts, so
// calls another request makes on that run at the same time would be counted too; run nothing else meanwhile.
// --model and --effort override the routes of the purposes in --purpose (by default write, revise, edit-resume,
// improve-ats and check-claims) for this process only, as a row edit would. A running server cannot see that, so with either flag
// the applications are written in this process instead of through the server. --no-reference skips the reference
// check, to recheck later with --recheck.
// --claims reruns only the app's claim check (lib/claims.ts as it is now) on the drafts an earlier label wrote, and on
// the fixed drafts in scripts/fixtures/planted-claims.json, whose planted unsupported claims it should catch. It reports
// check-claims output tokens per call, the flag rate on the earlier drafts, and the planted claims caught, so two
// versions of the check compare on the same drafts. --trials repeats it.
// --cache n measures the stored claim verdicts (lib/claims.ts). Without a model it reports the repeat rate over the
// last 20 stored applications: the share of checked passages an earlier one of them already had, which the store
// would answer. Then it replays the final drafts of the last n applications through the claim check twice, oldest
// first: with the store emptied before each draft, as before verdicts were stored, and with it emptied once at the
// start. Each pass reports check-claims calls, their tokens, and the passages answered from the store.
// --ats rescores the drafts an earlier label wrote, three times: with the keyword support cache emptied before each
// application, emptied once before all four, and full. It reports support-ats-keywords calls and tokens, the keywords
// asked against those the empty-cache pass asked, and each ATS score and ceiling.
// --here writes in this process even without a route override, so the measured code is this checkout's, not the
// server's. --fresh forgets each posting's stored requirements and keywords before writing it, so the calls that read
// the posting are counted. --trials repeats the postings. --improve runs Improve on each written application, as
// the page's button does, and records its score without saving it. Every row records the posting-reading calls and
// the cost of all the application's model calls, scoring included, next to the writer's own.
// Usage: node --env-file=.env --import ./scripts/ts-register.mjs scripts/eval-writer.mjs <label> --run <runId> [--base http://localhost:7586]
//        [--model <id>] [--effort low|medium|high] [--purpose write,revise,edit-resume,improve-ats,check-claims] [--no-reference] [--postings 4]
//        [--here] [--fresh] [--trials 2] [--improve]
//        node --env-file=.env --import ./scripts/ts-register.mjs scripts/eval-writer.mjs <label> --recheck <earlier label>   (reference check only)
//        node --env-file=.env --import ./scripts/ts-register.mjs scripts/eval-writer.mjs <label> --claims <earlier label> [--trials 2]   (claim check only)
//        node --env-file=.env --import ./scripts/ts-register.mjs scripts/eval-writer.mjs <label> --cache 4   (stored claim verdicts)
//        node --env-file=.env --import ./scripts/ts-register.mjs scripts/eval-writer.mjs <label> --ats <earlier label>   (keyword support cache only)
import { appendFile, mkdir, readFile } from "node:fs/promises"
import { parseArgs } from "node:util"

import { anthropic } from "@ai-sdk/anthropic"
import { generateText, Output } from "ai"
import pg from "pg"
import { z } from "zod"

import { routes } from "../lib/ai.ts"
import { IMPROVE_GAP, needsImprove } from "../lib/ats-keywords.ts"
import { claimPassages, droppedNumbers } from "../lib/passages.ts"
import { costUsd } from "../lib/pricing.ts"
import { followTask } from "./follow-task.mjs"

const {
  values: { run: RUN_ID, base, recheck, claims, cache: replay, ats, trials, model, effort, purpose, "no-reference": noReference, postings, here, fresh, improve },
  positionals: [label],
} = parseArgs({
  allowPositionals: true,
  options: {
    run: { type: "string" },
    base: { type: "string", default: "http://localhost:7586" },
    recheck: { type: "string" },
    claims: { type: "string" },
    cache: { type: "string" },
    ats: { type: "string" },
    trials: { type: "string", default: "1" },
    model: { type: "string" },
    effort: { type: "string" },
    purpose: { type: "string", default: "write,revise,edit-resume,improve-ats,check-claims" },
    "no-reference": { type: "boolean", default: false },
    postings: { type: "string", default: "4" },
    here: { type: "boolean", default: false },
    fresh: { type: "boolean", default: false },
    improve: { type: "boolean", default: false },
  },
})
if (!label) throw new Error("Pass a label for this measurement")
if (!RUN_ID && !recheck && !claims && !replay && !ats) throw new Error("Pass --run <id of an earlier search run>")
const inProcess = Boolean(model || effort || here || improve)
for (const p of purpose.split(",")) {
  if (!routes[p]) throw new Error(`No route for ${p}`)
  if (model) routes[p] = { ...routes[p], model }
  if (effort) routes[p] = { ...routes[p], effort }
}
const WRITER_PURPOSES = ["write", "revise", "check-claims"]
const POSTING_READS = ["read-posting", "extract-requirements", "extract-ats-keywords"]
/** As the application page decides to show Improve, and Improve decides to run. */
const offersImprove = needsImprove

let referenceCost = 0
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL ?? "postgres://provenfit:provenfit@localhost:7587/provenfit" })

const ReferenceSchema = z.object({
  claims: z.array(
    z.object({
      location: z.string(),
      claim: z.string(),
      evidence: z.string(),
      verdict: z.enum(["supported", "unsupported"]),
      reason: z.string(),
    })
  ),
})

// Frozen copy of the claim checker as of commit 7cf8f52. Do not edit: it is the ruler, not the thing measured.
const REFERENCE_SYSTEM = `You fact-check application documents against the candidate's resume, which is the only source of truth.
Split every passage into its factual claims about the candidate: each activity, responsibility, scope, frequency, skill, metric, and outcome. Judge each one separately, and list every claim, not only the problems.
A claim is supported only when a resume chunk states it or plainly implies it; name that chunk. It is unsupported when it adds anything the resume does not contain, even if it sounds plausible for the role. Words like "routinely", "independently", "led", or "owned" are claims too and need support.
Skip statements about the employer, the role, or the candidate's interest in it. Refer to the person only as "the resume" or "the candidate", never with a pronoun.`

function passages(docs, profile) {
  const out = docs.coverLetter.paragraphs.map((p, i) => ({ location: `P${i + 1}`, text: p.text }))
  out.push({ location: "S", text: docs.resume.summary })
  for (const role of docs.resume.experience) {
    const original = new Set(profile.experience[role.experienceIndex]?.bullets ?? [])
    role.bullets.forEach((b, i) => {
      if (!original.has(b.text)) out.push({ location: `B${role.experienceIndex}.${i}`, text: b.text })
    })
  }
  return out
}

async function referenceCheck(docs) {
  const [{ profile }] = (await db.query("select profile from profile where id = 1")).rows
  const chunks = (
    await db.query(
      "select id, header, text from chunks where status = 'confirmed' and kind not in ('guidance', 'history') order by kind, experience_index nulls last, id"
    )
  ).rows
  const resume = chunks.map((c) => `<chunk id="${c.id}">\n${c.header}\n${c.text}\n</chunk>`).join("\n")
  const text = passages(docs, profile)
    .map((p) => `[${p.location}] ${p.text}`)
    .join("\n\n")
  const { output, usage } = await generateText({
    model: anthropic("claude-opus-5-5"),
    maxOutputTokens: 16000,
    instructions: REFERENCE_SYSTEM,
    prompt: `RESUME\n${resume}\n\nPASSAGES TO CHECK\n${text}`,
    output: Output.object({ schema: ReferenceSchema }),
    providerOptions: { anthropic: { effort: "medium" } },
  })
  referenceCost += costUsd("claude-opus-5-5", {
    inputTokens: usage.inputTokens ?? 0,
    outputTokens: usage.outputTokens ?? 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    webSearches: 0,
  })
  return output.claims.filter((c) => c.verdict === "unsupported")
}

async function knowledgeBase() {
  const [{ profile }] = (await db.query("select profile from profile where id = 1")).rows
  const chunks = (await db.query("select id, text, experience_index from chunks where status <> 'retired'")).rows
  return { profile, chunks: chunks.map((c) => ({ id: c.id, text: c.text, experienceIndex: c.experience_index ?? undefined })) }
}

/** Rewritten bullets: how many, how many carry a number, their mean length, and the numbers they left out. */
function bulletShape(docs, kb) {
  const bullets = claimPassages(docs, kb).filter((p) => p.location.startsWith("B"))
  const dropped = droppedNumbers(docs, kb)
  return {
    rewrittenBullets: bullets.length,
    bulletsWithNumber: bullets.filter((b) => /\d/.test(b.text)).length,
    meanBulletWords: bullets.length ? bullets.reduce((s, b) => s + b.text.split(/\s+/).length, 0) / bullets.length : 0,
    droppedNumbers: dropped.length,
    droppedClaims: dropped.map((d) => `${d.location} ${d.claim}`),
  }
}

if (recheck) {
  const lines = (await readFile(".audit/hillclimb/writer-eval.jsonl", "utf8")).trim().split("\n").map((l) => JSON.parse(l))
  const source = lines.findLast((l) => l.label === recheck)
  if (!source) throw new Error(`No measurement labeled ${recheck}`)
  const kb = await knowledgeBase()
  let total = 0
  for (const row of source.rows.filter((r) => r.applicationId)) {
    const [{ doc }] = (await db.query("select doc from applications where id = $1", [row.applicationId])).rows
    const unsupported = await referenceCheck(doc.docs)
    total += unsupported.length
    const shape = bulletShape(doc.docs, kb)
    console.log(`${row.jobId.split("/").at(-3)} ref=${unsupported.length} dropped=${shape.droppedNumbers} numbered=${shape.bulletsWithNumber}/${shape.rewrittenBullets}`)
  }
  console.log(`${label}: rechecked ${recheck}, reference unsupported ${total}`)
  await db.end()
  process.exit(0)
}

if (replay) {
  const [{ checkClaims, passageHash }, { currentKnowledgeBase }, { query }] = await Promise.all([
    import("../lib/claims.ts"),
    import("../lib/knowledge.ts"),
    import("../lib/db.ts"),
  ])
  const appKb = await currentKnowledgeBase()
  const recent = (await db.query("select id, doc from applications order by created_at desc limit 20")).rows.reverse()
  const checkedIn = (docs) => claimPassages(docs, appKb).filter((p) => p.location !== "H")
  const seen = new Set()
  let repeated = 0
  let total = 0
  for (const { doc } of recent) {
    const hashes = checkedIn(doc.docs).map(passageHash)
    repeated += hashes.filter((h) => seen.has(h)).length
    total += hashes.length
    for (const h of hashes) seen.add(h)
  }
  console.log(`repeat rate over the last ${recent.length} applications: ${repeated}/${total} passages (${((100 * repeated) / total).toFixed(0)}%)`)
  const drafts = recent.slice(-Number(replay)).map((r) => r.doc.docs)
  const out = { label, at: new Date().toISOString(), route: routes["check-claims"], repeatRate: { applications: recent.length, repeated, total }, passes: {} }
  for (const pass of ["without", "with"]) {
    await query("delete from claim_verdicts")
    const sum = { checks: drafts.length, calls: 0, uncached: 0, cacheRead: 0, cacheWrite: 0, output: 0, passages: 0, stored: 0 }
    for (const [i, docs] of drafts.entries()) {
      if (pass === "without") await query("delete from claim_verdicts")
      const passages = checkedIn(docs)
      const known = new Set((await query("select passage_hash from claim_verdicts")).map((r) => r.passage_hash))
      const stored = passages.filter((p) => known.has(passageHash(p))).length
      const runId = `eval-cache-${label}-${pass}-${i + 1}`
      await checkClaims(appKb, docs, runId)
      // A call's trace is written without being awaited, so wait for it to land.
      let calls = []
      for (let t = 0; stored < passages.length && !calls.length && t < 50; t++) {
        calls = (await db.query("select * from llm_calls where run_id = $1 and purpose = 'check-claims' and ok", [runId])).rows
        if (!calls.length) await new Promise((resolve) => setTimeout(resolve, 100))
      }
      sum.calls += calls.length
      for (const c of calls) {
        sum.uncached += c.input_tokens
        sum.cacheRead += c.cache_read_tokens
        sum.cacheWrite += c.cache_write_tokens
        sum.output += c.output_tokens
      }
      sum.passages += passages.length
      sum.stored += stored
      console.log(`${pass} ${i + 1}: ${stored}/${passages.length} passages stored, ${calls.length} call(s)${calls.map((c) => ` in ${c.input_tokens}/${c.cache_read_tokens}/${c.cache_write_tokens} out ${c.output_tokens}`).join("")}`)
    }
    out.passes[pass] = sum
    console.log(`${pass} the store: ${sum.calls} calls for ${sum.checks} checks, input uncached/read/written ${sum.uncached}/${sum.cacheRead}/${sum.cacheWrite}, output ${sum.output}, passages from the store ${sum.stored}/${sum.passages}`)
  }
  await mkdir(".audit/hillclimb", { recursive: true })
  await appendFile(".audit/hillclimb/claim-cache-eval.jsonl", `${JSON.stringify(out)}
`)
  await db.end()
  process.exit(0)
}

if (claims) {
  const lines = (await readFile(".audit/hillclimb/writer-eval.jsonl", "utf8")).trim().split("\n").map((l) => JSON.parse(l))
  const source = lines.findLast((l) => l.label === claims)
  if (!source) throw new Error(`No measurement labeled ${claims}`)
  const [{ checkClaims }, { currentKnowledgeBase }] = await Promise.all([import("../lib/claims.ts"), import("../lib/knowledge.ts")])
  const appKb = await currentKnowledgeBase()
  const fixture = JSON.parse(await readFile("scripts/fixtures/planted-claims.json", "utf8"))
  const fixtureKb = {
    profile: { name: fixture.profile.name, experience: fixture.profile.experience },
    preferences: {},
    chunks: fixture.chunks.map((c) => ({
      title: c.id,
      header: `${fixture.profile.name} > ${c.id}`,
      context: "",
      status: "confirmed",
      source: "resume:sample-resume.md",
      note: "",
      updatedAt: "2026-10-01",
      vector: [],
      ...c,
    })),
    resumeFileName: "sample-resume.md",
    builtAt: "2026-10-01T00:00:00.000Z",
  }
  const fixtureDocs = (d) => ({
    coverLetter: { greeting: "Hello,", paragraphs: d.paragraphs.map((text) => ({ text, citations: [] })), closing: "Sincerely," },
    resume: {
      headline: "",
      summary: d.summary,
      experience: d.bullets.map((bullets, experienceIndex) => ({
        experienceIndex,
        bullets: bullets.map((text) => ({ text, citation: "" })),
      })),
      skills: [],
    },
  })
  const { query } = await import("../lib/db.ts")
  let checks = 0
  /** Runs the check once and reads the output tokens of its model calls from llm_calls, under a run id of its own. */
  async function check(kb, docs) {
    const runId = `eval-claims-${label}-${++checks}`
    // This measures the model's check, so no passage may be answered from verdicts stored earlier.
    await query("delete from claim_verdicts")
    const result = await checkClaims(kb, docs, runId)
    // The trace is written without being awaited, so wait for it to land.
    for (let i = 0; i < 50; i++) {
      const calls = (await db.query("select output_tokens from llm_calls where run_id = $1 and purpose = 'check-claims' and ok", [runId])).rows
      if (calls.length) return { result, outputTokens: calls.map((c) => c.output_tokens) }
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    throw new Error(`No trace for ${runId}`)
  }
  const stored = source.rows.filter((r) => r.applicationId)
  const drafts = []
  for (const row of stored) drafts.push((await db.query("select doc from applications where id = $1", [row.applicationId])).rows[0].doc.docs)
  const plantedTotal = fixture.drafts.reduce((s, d) => s + d.planted.length, 0)
  const out = { label, at: new Date().toISOString(), claims, route: routes["check-claims"], trials: [] }
  for (let t = 0; t < Number(trials); t++) {
    const tokens = []
    let flagged = 0
    let checked = 0
    const flags = []
    for (const docs of drafts) {
      const { result, outputTokens } = await check(appKb, docs)
      tokens.push(...outputTokens)
      flagged += result.unsupported.length
      flags.push(...result.unsupported.map((u) => `${u.location} ${u.claim} | ${u.reason}`))
      checked += claimPassages(docs, appKb).filter((p) => p.location !== "H").length
    }
    let caught = 0
    let falseFlags = 0
    const missed = []
    for (const d of fixture.drafts) {
      const { result, outputTokens } = await check(fixtureKb, fixtureDocs(d))
      tokens.push(...outputTokens)
      const at = new Set(result.unsupported.map((u) => u.location))
      const planted = new Set(d.planted.map((p) => p.location))
      for (const p of d.planted) {
        if (at.has(p.location)) caught++
        else missed.push(`${d.name} ${p.location} ${p.kind}`)
      }
      falseFlags += [...at].filter((l) => !planted.has(l)).length
      flags.push(...result.unsupported.filter((u) => !planted.has(u.location)).map((u) => `${d.name} ${u.location} ${u.claim} | ${u.reason}`))
    }
    const trial = { outputTokens: tokens, meanOutputTokens: tokens.reduce((s, n) => s + n, 0) / tokens.length, flagged, checked, caught, plantedTotal, falseFlags, missed, flags }
    out.trials.push(trial)
    console.log(
      `trial ${t + 1}: check-claims output ${trial.meanOutputTokens.toFixed(0)} tokens per call (${tokens.join(" ")}), flag rate ${flagged}/${checked}, planted caught ${caught}/${plantedTotal}, false flags on planted drafts ${falseFlags}${missed.length ? `, missed: ${missed.join("; ")}` : ""}`
    )
    for (const f of flags) console.log(`  flagged ${f}`)
  }
  await mkdir(".audit/hillclimb", { recursive: true })
  await appendFile(".audit/hillclimb/claims-eval.jsonl", `${JSON.stringify(out)}\n`)
  await db.end()
  process.exit(0)
}

if (ats) {
  const lines = (await readFile(".audit/hillclimb/writer-eval.jsonl", "utf8")).trim().split("\n").map((l) => JSON.parse(l))
  const source = lines.findLast((l) => l.label === ats)
  if (!source) throw new Error(`No measurement labeled ${ats}`)
  const [{ scoreResume }, { currentKnowledgeBase }] = await Promise.all([import("../lib/ats.ts"), import("../lib/knowledge.ts")])
  const appKb = await currentKnowledgeBase()
  const applications = []
  for (const row of source.rows.filter((r) => r.applicationId))
    applications.push((await db.query("select doc from applications where id = $1", [row.applicationId])).rows[0].doc)
  const stored = async () => Number((await db.query("select count(*) as n from ats_support")).rows[0].n)
  // The table is only a cache. Emptied before each application, every posting asks about all its keywords, as when the
  // old in-memory cache missed; emptied once, later postings reuse earlier answers; scored again, nothing is asked.
  const passes = { without: [], with: [], warm: [] }
  for (const [pass, rows] of Object.entries(passes)) {
    if (pass === "with") await db.query("delete from ats_support")
    for (const [i, application] of applications.entries()) {
      if (pass === "without") await db.query("delete from ats_support")
      const before = await stored()
      const report = await scoreResume(appKb, { ...application, runId: `eval-ats-${label}-${pass}-${i}` })
      rows.push({ id: application.id, score: report.score, ceiling: report.ceiling, answered: (await stored()) - before })
    }
  }
  // The trace is written without being awaited, so give the last one time to land.
  await new Promise((resolve) => setTimeout(resolve, 2000))
  const out = { label, at: new Date().toISOString(), ats, route: routes["support-ats-keywords"], passes: {} }
  for (const [pass, rows] of Object.entries(passes)) {
    const calls = (
      await db.query(
        "select input_tokens, output_tokens, cache_read_tokens, cache_write_tokens from llm_calls where run_id like $1 and purpose = 'support-ats-keywords'",
        [`eval-ats-${label}-${pass}-%`]
      )
    ).rows
    const sum = (k) => calls.reduce((s, c) => s + c[k], 0)
    out.passes[pass] = {
      calls: calls.length,
      uncached: sum("input_tokens"),
      cacheRead: sum("cache_read_tokens"),
      cacheWrite: sum("cache_write_tokens"),
      output: sum("output_tokens"),
      answered: rows.reduce((s, r) => s + r.answered, 0),
      rows,
    }
  }
  // Without the cache every keyword checked is asked, so its answers count the keywords each pass needed.
  const needed = out.passes.without.answered
  for (const [pass, p] of Object.entries(out.passes)) {
    console.log(
      `${pass}: ${p.calls} calls, input ${p.cacheRead}/${p.cacheWrite}/${p.uncached} read/write/uncached, output ${p.output}, keywords asked ${p.answered}/${needed} (${needed ? (100 * (1 - p.answered / needed)).toFixed(0) : 0}% from cache) | ${p.rows.map((r) => `${r.id} ats=${r.score}/${r.ceiling}`).join(" ")}`
    )
  }
  await mkdir(".audit/hillclimb", { recursive: true })
  await appendFile(".audit/hillclimb/ats-eval.jsonl", `${JSON.stringify(out)}\n`)
  await db.end()
  process.exit(0)
}

const [source] = (await db.query("select doc from runs where id = $1", [RUN_ID])).rows
if (!source) throw new Error(`No search run ${RUN_ID}`)
const POSTINGS = Object.entries(source.doc.judged)
  .sort((a, b) => b[1].score - a[1].score)
  .slice(0, Number(postings))
  .map(([jobId]) => jobId)
const kb = await knowledgeBase()

/** Writes one application as POST /api/applications does, in this process so the route overrides apply. */
async function writeHere() {
  const [{ embed }, { createApplication, errorMessage }, { currentKnowledgeBase }, { jobText }, { store }] = await Promise.all([
    import("../lib/embeddings.ts"),
    import("../lib/pipeline.ts"),
    import("../lib/knowledge.ts"),
    import("../lib/rag/retrieve.ts"),
    import("../lib/store.ts"),
  ])
  const run = await store.run(RUN_ID)
  // Loads the embedding model before the clock starts, as a warm server would have it.
  await embed(["warm up"], "RETRIEVAL_QUERY")
  return async (jobId) => {
    try {
      const job = run.jobs.find((j) => j.id === jobId)
      const [vector] = await embed([jobText(job)], "RETRIEVAL_QUERY")
      const kb = await currentKnowledgeBase()
      return { ok: true, body: { applicationId: await createApplication(run.id, job, vector, run.judged[job.id]?.score ?? 0, kb) } }
    } catch (error) {
      return { ok: false, body: { error: errorMessage(error) } }
    }
  }
}
const write = inProcess
  ? await writeHere()
  : async (jobId) => {
      // The route starts a write task and answers at once, so the clock runs to the task's end, not the response.
      const response = await fetch(`${base}/api/applications`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ runId: RUN_ID, jobId }),
      })
      try {
        const { result } = await followTask(base, response)
        return { ok: true, body: result }
      } catch (error) {
        return { ok: false, status: response.status, body: { error: error.message } }
      }
    }
const improveApp = improve ? await Promise.all([import("../lib/ats.ts"), import("../lib/knowledge.ts")]) : undefined
const rows = []
let errors = 0
for (const jobId of Array.from({ length: Number(trials) }, () => POSTINGS).flat()) {
  if (fresh) await db.query("update jobs set requirements = null, ats_terms = null where id = $1", [jobId])
  const mark = Number((await db.query("select coalesce(max(id), 0) as id from llm_calls")).rows[0].id)
  const started = performance.now()
  const response = await write(jobId)
  const body = response.body
  const seconds = (performance.now() - started) / 1000
  const calls = (
    await db.query(
      `select purpose, model, ok, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, web_searches, latency_ms
       from llm_calls where id > $1 and run_id = $2 order by id`,
      [mark, RUN_ID]
    )
  ).rows
  // Calls run in parallel at times, so these sums can add up to more than the wall time.
  const latencyMs = {}
  for (const c of calls) latencyMs[c.purpose] = (latencyMs[c.purpose] ?? 0) + c.latency_ms
  // Input tokens per purpose: read from the prompt cache, written to it, and uncached.
  const cache = {}
  for (const c of calls) {
    const sum = (cache[c.purpose] ??= { read: 0, write: 0, uncached: 0 })
    sum.read += c.cache_read_tokens
    sum.write += c.cache_write_tokens
    sum.uncached += c.input_tokens
  }
  const writerCalls = calls.filter((c) => WRITER_PURPOSES.includes(c.purpose))
  const priced = (cs) =>
    cs.reduce(
      (sum, c) =>
        sum +
        (costUsd(c.model, {
          inputTokens: c.input_tokens,
          outputTokens: c.output_tokens,
          cacheReadTokens: c.cache_read_tokens,
          cacheWriteTokens: c.cache_write_tokens,
          webSearches: c.web_searches,
        }) ?? NaN),
      0
    )
  const cost = priced(writerCalls)
  const allCost = priced(calls)
  const postingReads = calls.filter((c) => POSTING_READS.includes(c.purpose)).length
  if (!response.ok || !body.applicationId) {
    errors++
    rows.push({ jobId, error: body.error ?? response.status ?? "failed", cost, allCost, postingReads, seconds, latencyMs, cache })
    continue
  }
  const [{ doc }] = (await db.query("select doc from applications where id = $1", [body.applicationId])).rows
  const unsupported = noReference ? null : await referenceCheck(doc.docs)
  // The app's check skips the headline, a pitch rather than a claim.
  const checked = claimPassages(doc.docs, kb).filter((p) => p.location !== "H").length
  const selfUnsupported = doc.claimCheck?.unsupported.length ?? null
  let improved = null
  if (improveApp) {
    const [{ improveForAts }, { currentKnowledgeBase }] = improveApp
    const result = await improveForAts(await currentKnowledgeBase(), doc).catch((error) => ({ error: error.message }))
    improved = result.error ? { error: result.error } : { score: result.ats.score, ceiling: result.ats.ceiling, changed: result.changed }
  }
  rows.push({
    jobId,
    applicationId: body.applicationId,
    cost,
    allCost,
    postingReads,
    improved,
    seconds,
    latencyMs,
    cache,
    calls: writerCalls.map((c) => `${c.purpose}:${c.model}${c.ok ? "" : "!"}`).join(" "),
    selfUnsupported,
    checkedPassages: checked,
    flagRate: selfUnsupported === null || !checked ? null : selfUnsupported / checked,
    atsScore: doc.ats?.score ?? null,
    atsCeiling: doc.ats?.ceiling ?? null,
    offersImprove: doc.ats ? offersImprove(doc.ats) : null,
    belowCeiling: doc.ats?.ceiling == null ? null : doc.ats.ceiling - doc.ats.score >= IMPROVE_GAP,
    referenceUnsupported: unsupported?.length ?? null,
    referenceClaims: unsupported?.map((u) => `${u.location} ${u.claim}`) ?? null,
    ...bulletShape(doc.docs, kb),
  })
}

const costs = rows.map((r) => r.cost).sort((a, b) => a - b)
const median = (xs) => {
  const sorted = xs.filter((x) => x != null).sort((a, b) => a - b)
  return sorted.length ? sorted[Math.floor((sorted.length - 1) / 2)] : null
}
const quantile = (xs, q) => {
  const sorted = xs.filter((x) => x != null).sort((a, b) => a - b)
  return sorted.length ? sorted[Math.ceil(q * sorted.length) - 1] : null
}
const written = rows.filter((r) => !r.error)
const purposes = [...new Set(rows.flatMap((r) => Object.keys(r.latencyMs)))]
const checkedTotal = written.reduce((s, r) => s + (r.selfUnsupported === null ? 0 : r.checkedPassages), 0)
const summary = {
  label,
  at: new Date().toISOString(),
  route: Object.fromEntries(purpose.split(",").map((p) => [p, routes[p]])),
  postings: rows.length,
  written: rows.length - errors,
  errors,
  medianCost: costs[Math.floor((costs.length - 1) / 2)] ?? 0,
  medianAllCost: median(rows.map((r) => r.allCost)),
  p90Seconds: quantile(rows.map((r) => r.seconds), 0.9),
  postingReads: rows.reduce((s, r) => s + r.postingReads, 0),
  medianImprovedScore: improve ? median(written.map((r) => r.improved?.score)) : null,
  totalCost: costs.reduce((s, c) => s + c, 0),
  medianSeconds: median(rows.map((r) => r.seconds)),
  medianLatencyMs: Object.fromEntries(purposes.map((p) => [p, median(rows.map((r) => r.latencyMs[p] ?? 0))])),
  medianAtsScore: median(written.map((r) => r.atsScore)),
  medianAtsCeiling: median(written.map((r) => r.atsCeiling)),
  offersImprove: written.filter((r) => r.offersImprove).length,
  belowCeiling: written.filter((r) => r.belowCeiling).length,
  flagRate: checkedTotal ? written.reduce((s, r) => s + (r.selfUnsupported ?? 0), 0) / checkedTotal : null,
  referenceUnsupported: noReference ? null : rows.reduce((s, r) => s + (r.referenceUnsupported ?? 0), 0),
  referenceCost,
  droppedNumbers: rows.reduce((s, r) => s + (r.droppedNumbers ?? 0), 0),
  bulletsWithNumber: rows.reduce((s, r) => s + (r.bulletsWithNumber ?? 0), 0),
  rewrittenBullets: rows.reduce((s, r) => s + (r.rewrittenBullets ?? 0), 0),
  rows,
}
await mkdir(".audit/hillclimb", { recursive: true })
await appendFile(".audit/hillclimb/writer-eval.jsonl", `${JSON.stringify(summary)}\n`)
for (const r of rows) {
  const ms = Object.entries(r.latencyMs).map(([p, v]) => `${p}=${(v / 1000).toFixed(0)}s`).join(" ")
  console.log(
    `${r.jobId.split("/").at(-3) ?? r.jobId} $${r.cost.toFixed(4)} ${r.seconds.toFixed(0)}s ${r.error ? `ERROR ${r.error}` : `ats=${r.atsScore}/${r.atsCeiling}${r.improved ? ` improved=${r.improved.score ?? r.improved.error}` : ""}${r.offersImprove ? " improve" : ""}${r.belowCeiling ? ` gap>=${IMPROVE_GAP}` : ""} self=${r.selfUnsupported}/${r.checkedPassages} ref=${r.referenceUnsupported} dropped=${r.droppedNumbers} numbered=${r.bulletsWithNumber}/${r.rewrittenBullets} words=${r.meanBulletWords.toFixed(0)} | ${r.calls}`} | ${ms}`
  )
}
console.log(
  `${label}: written ${summary.written}/${summary.postings}, errors ${errors}, median $${summary.medianCost.toFixed(4)}, total $${summary.totalCost.toFixed(4)}, reference unsupported ${summary.referenceUnsupported ?? "-"} ($${referenceCost.toFixed(4)}), dropped numbers ${summary.droppedNumbers}, numbered bullets ${summary.bulletsWithNumber}/${summary.rewrittenBullets}`
)
for (const [i, r] of rows.entries()) {
  const parts = Object.entries(r.cache).map(([p, c]) => `${p} ${c.read}/${c.write}/${c.uncached}`)
  console.log(`application ${i + 1} cache read/write/uncached: ${parts.join(", ")}`)
}
console.log(
  `median ${summary.medianSeconds?.toFixed(0)}s, p90 ${summary.p90Seconds?.toFixed(0)}s, all calls median $${summary.medianAllCost?.toFixed(4)}, posting reads ${summary.postingReads}/${rows.length}, ATS ${summary.medianAtsScore}/${summary.medianAtsCeiling}${improve ? ` (after Improve ${summary.medianImprovedScore})` : ""}, Improve offered ${summary.offersImprove}/${summary.written}, ${IMPROVE_GAP}+ below ceiling ${summary.belowCeiling}/${summary.written}, flag rate ${summary.flagRate === null ? "-" : `${(summary.flagRate * 100).toFixed(0)}%`} | ${Object.entries(summary.medianLatencyMs).map(([p, v]) => `${p}=${(v / 1000).toFixed(0)}s`).join(" ")}`
)
await db.end()
// The app's own database pool, opened when writing in this process, would keep it alive.
process.exit(0)
