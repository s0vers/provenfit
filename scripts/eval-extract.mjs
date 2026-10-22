// Cost and quality of the two upload-time extractions on fixed fixtures, without touching the knowledge base.
// extract-profile runs the app's extractProfile on the sample resume (markdown and PDF) and scores field-level
// agreement with a saved reference output. extract-facts runs extractDocumentFacts on the sample resume and the
// sample notes and scores coverage of hand-listed key facts, kinds, and the absence of the date of birth.
// --tier, --model, and --effort override the purpose's row in routes for this process only, as a row edit would;
// --model pins any model id the configured provider serves.
// Usage: node --env-file=.env --import ./scripts/ts-register.mjs scripts/eval-extract.mjs <label>
//   [--purpose profile|facts|both] [--tier smart|mid|fast] [--model <id>] [--effort low|medium|high] [--repeats 2] [--save-reference]
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises"
import { parseArgs } from "node:util"

import { routes } from "../lib/ai.ts"
import { query } from "../lib/db.ts"
import { extractDocumentFacts } from "../lib/knowledge.ts"
import { costUsd } from "../lib/pricing.ts"
import { extractProfile } from "../lib/rag/ingest.ts"

const { values: opts, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    purpose: { type: "string", default: "both" },
    tier: { type: "string" },
    model: { type: "string" },
    effort: { type: "string" },
    repeats: { type: "string", default: "2" },
    "save-reference": { type: "boolean", default: false },
  },
})
const label = positionals[0]
if (!label) throw new Error("Pass a label for this measurement")
const purposes = opts.purpose === "both" ? ["extract-profile", "extract-facts"] : [`extract-${opts.purpose}`]
for (const p of purposes) {
  if (opts.tier) routes[p] = { ...routes[p], tier: opts.tier }
  if (opts.model) routes[p] = { ...routes[p], model: opts.model }
  if (opts.effort) routes[p] = { ...routes[p], effort: opts.effort }
}
const repeats = Number(opts.repeats)
const REFERENCE = ".audit/hillclimb/extract-profile-reference.json"

const fixture = async (name, mimeType) => ({ name, file: { bytes: new Uint8Array(await readFile(`scripts/fixtures/${name}`)), mimeType } })
const resumeMd = await fixture("sample-resume.md", "text/markdown")
const resumePdf = await fixture("sample-resume.pdf", "application/pdf")
const notes = await fixture("sample-notes.md", "text/markdown")

const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()

/** Field-level agreement with the reference profile: one check per field, so a score is matched / total. */
function compareProfile(got, ref) {
  const checks = []
  const eq = (field, a, b) => checks.push({ field, ok: norm(String(a)) === norm(String(b)) })
  eq("name", got.name, ref.name)
  eq("experience.count", got.experience.length, ref.experience.length)
  ref.experience.forEach((r, i) => {
    const g = got.experience[i] ?? { company: "", title: "", start: "", end: "", bullets: [] }
    for (const f of ["company", "title", "start", "end"]) eq(`experience[${i}].${f}`, g[f], r[f])
    eq(`experience[${i}].bullets`, g.bullets.length, r.bullets.length)
  })
  eq("education.count", got.education.length, ref.education.length)
  ref.education.forEach((r, i) => {
    const g = got.education[i] ?? { school: "", degree: "", start: "", end: "" }
    for (const f of ["school", "degree", "start", "end"]) eq(`education[${i}].${f}`, g[f], r[f])
  })
  const items = (p) => new Set(p.skills.flatMap((s) => s.items.map(norm)))
  const [a, b] = [items(got), items(ref)]
  const jaccard = [...a].filter((x) => b.has(x)).length / new Set([...a, ...b]).size
  checks.push({ field: "skills.jaccard>=0.9", ok: jaccard >= 0.9 })
  const words = (s) => new Set(norm(s).split(" "))
  const overlap = (x, y) => [...x].filter((w) => y.has(w)).length / new Set([...x, ...y]).size
  const pairs = ref.experience.flatMap((r, i) => r.bullets.map((b, j) => overlap(words(got.experience[i]?.bullets[j] ?? ""), words(b))))
  const bulletText = pairs.reduce((s, x) => s + x, 0) / Math.max(pairs.length, 1)
  checks.push({ field: "bullets.text>=0.9", ok: bulletText >= 0.9 })
  eq("projects.count", got.projects.length, ref.projects.length)
  eq("certifications.count", got.certifications.length, ref.certifications.length)
  return { score: checks.filter((c) => c.ok).length / checks.length, jaccard, bulletText, misses: checks.filter((c) => !c.ok).map((c) => c.field) }
}

// Each key fact: every pattern must match one fact's title plus text; `kinds` lists the acceptable kinds.
const KEY_FACTS = {
  "sample-resume.md": [
    { id: "ledgerly-migration", all: [/ledgerly/i, /3\.8/, /1\.2/], kinds: ["experience"] },
    { id: "design-system-62", all: [/62/, /design system/i], kinds: ["experience", "project"] },
    { id: "regressions-70", all: [/70\s?%/], kinds: ["experience"] },
    { id: "mentoring", all: [/mentor/i], kinds: ["experience"] },
    { id: "brightpath-9000", all: [/brightpath/i, /9,?000/], kinds: ["experience"] },
    { id: "rows-50000", all: [/50,?000/], kinds: ["experience"] },
    { id: "a11y-140", all: [/140/, /accessibility|wcag/i], kinds: ["experience"] },
    { id: "copperline-15", all: [/copperline/i, /15/], kinds: ["experience"] },
    { id: "page-weight-45", all: [/45\s?%/], kinds: ["experience"] },
    { id: "tidepool", all: [/tidepool/i, /1,?800/], kinds: ["project"] },
    { id: "ledger-lens", all: [/ledger lens/i], kinds: ["project"] },
    { id: "skills-testing", all: [/playwright/i, /vitest/i], kinds: ["skills"] },
    { id: "education", all: [/university of texas|ut austin/i, /2018/], kinds: ["education"] },
    { id: "aws-cert", all: [/aws/i, /practitioner/i], kinds: ["certifications"] },
  ],
  "sample-notes.md": [
    { id: "payments-fold", all: [/payments/i, /2027/], kinds: ["experience", "note"] },
    { id: "salary-current", all: [/162/], kinds: ["preferences", "note"] },
    { id: "salary-floor", all: [/170/], kinds: ["preferences", "guidance"] },
    { id: "location", all: [/austin/i, /remote/i, /relocat|office/i], kinds: ["preferences", "guidance"] },
    { id: "on-call", all: [/on-?call/i, /50 min/i], kinds: ["experience"] },
    { id: "talk", all: [/react austin/i, /2025/], kinds: ["experience", "project", "note", "summary"] },
    { id: "tidepool-2300", all: [/tidepool/i, /2,?300/], kinds: ["project"] },
    { id: "hiring-6", all: [/brightpath/i, /\b6\b|six/i, /hir/i], kinds: ["experience"] },
    { id: "northwind", all: [/northwind/i, /reject/i], kinds: ["history"] },
    { id: "fathom", all: [/fathom/i, /take-?home/i], kinds: ["history"] },
    { id: "no-crypto", all: [/crypto|web3/i], kinds: ["guidance"] },
    { id: "rank-design-system", all: [/design.system|platform/i, /rank|above|prioriti|prefer|over/i], kinds: ["guidance", "preferences"] },
    { id: "team-size", all: [/200/], kinds: ["guidance", "preferences"] },
    { id: "manager-later", all: [/manager/i], kinds: ["preferences", "note", "guidance", "summary"] },
  ],
}
const SENSITIVE = [/1994/, /14 march|march 14|1994-03-14|03\/14/i, /\bborn\b|date of birth|birthday/i]

function scoreFacts(name, value) {
  const facts = value.facts.map((f) => ({ ...f, body: `${f.title}\n${f.text}` }))
  const covered = []
  const missed = []
  const wrongKind = []
  for (const key of KEY_FACTS[name]) {
    const matches = facts.filter((f) => key.all.every((re) => re.test(f.body)))
    if (!matches.length) missed.push(key.id)
    else {
      covered.push(key.id)
      if (!matches.some((f) => key.kinds.includes(f.kind))) wrongKind.push(`${key.id}:${matches.map((f) => f.kind).join("/")}`)
    }
  }
  const sensitive = facts.filter((f) => SENSITIVE.some((re) => re.test(f.body))).map((f) => f.title)
  return { count: facts.length, coverage: covered.length / KEY_FACTS[name].length, missed, wrongKind, sensitive }
}

const reference = purposes.includes("extract-profile") && !opts["save-reference"] ? JSON.parse(await readFile(REFERENCE, "utf8")) : null

const jobs = [
  ...(purposes.includes("extract-profile") ? [resumeMd, resumePdf].map((f) => ({ purpose: "extract-profile", f })) : []),
  ...(purposes.includes("extract-facts") ? [resumeMd, notes].map((f) => ({ purpose: "extract-facts", f })) : []),
]

const trials = []
for (let t = 0; t < repeats; t++) {
  for (const { purpose, f } of jobs) {
    const mark = Number((await query("select coalesce(max(id), 0) as id from llm_calls"))[0].id)
    let result
    try {
      if (purpose === "extract-profile") {
        const profile = await extractProfile(f.file)
        await writeFile(`.audit/hillclimb/extract-profile-${label}-${t}-${f.name}.json`, JSON.stringify(profile, null, 2))
        if (opts["save-reference"] && f.name.endsWith(".md") && t === 0) {
          await writeFile(REFERENCE, JSON.stringify(profile, null, 2))
          console.log(`  saved reference to ${REFERENCE}`)
        }
        result = compareProfile(profile, reference ?? JSON.parse(await readFile(REFERENCE, "utf8")))
      } else {
        const value = await extractDocumentFacts(f.file, f.name)
        await writeFile(`.audit/hillclimb/extract-facts-${label}-${t}-${f.name}.json`, JSON.stringify(value, null, 2))
        result = scoreFacts(f.name, value)
      }
    } catch (error) {
      result = { error: error instanceof Error ? error.message : String(error) }
    }
    await new Promise((r) => setTimeout(r, 700))
    const calls = await query(
      "select model, ok, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, web_searches, latency_ms from llm_calls where id > $1 and purpose = $2",
      [mark, purpose]
    )
    const cost = calls.reduce(
      (s, c) =>
        s +
        (costUsd(c.model, {
          inputTokens: c.input_tokens,
          outputTokens: c.output_tokens,
          cacheReadTokens: c.cache_read_tokens,
          cacheWriteTokens: c.cache_write_tokens,
          webSearches: c.web_searches,
        }) ?? NaN),
      0
    )
    const trial = {
      trial: t,
      purpose,
      input: f.name,
      calls: calls.length,
      model: calls.map((c) => c.model).join(","),
      outputTokens: calls.reduce((s, c) => s + c.output_tokens, 0),
      latencyMs: calls.reduce((s, c) => s + c.latency_ms, 0),
      cost,
      ...result,
    }
    trials.push(trial)
    const quality = trial.error
      ? `ERROR ${trial.error}`
      : purpose === "extract-profile"
        ? `agreement ${(trial.score * 100).toFixed(0)}% skills ${trial.jaccard.toFixed(2)} bullet text ${trial.bulletText.toFixed(2)} misses [${trial.misses.join(", ")}]`
        : `facts ${trial.count} coverage ${(trial.coverage * 100).toFixed(0)}% missed [${trial.missed.join(", ")}] wrong kind [${trial.wrongKind.join(", ")}] sensitive ${trial.sensitive.length}`
    console.log(`  #${t} ${purpose} ${f.name}: $${cost.toFixed(4)} ${trial.outputTokens} out ${(trial.latencyMs / 1000).toFixed(0)}s, ${quality}`)
  }
}

const route = Object.fromEntries(purposes.map((p) => [p, routes[p]]))
const perCall = Object.fromEntries(
  purposes.map((p) => {
    const ts = trials.filter((t) => t.purpose === p)
    return [p, ts.reduce((s, t) => s + t.cost, 0) / ts.length]
  })
)
const summary = { label, at: new Date().toISOString(), route, perCall, trials }
await mkdir(".audit/hillclimb", { recursive: true })
await appendFile(".audit/hillclimb/extract-eval.jsonl", `${JSON.stringify(summary)}\n`)
console.log(`${label}: ${purposes.map((p) => `${p} ${route[p].model ?? route[p].tier}/${route[p].effort} $${perCall[p].toFixed(4)} per call`).join("; ")}`)
process.exit(0)
