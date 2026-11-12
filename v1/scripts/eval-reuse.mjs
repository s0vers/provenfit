// How alike past applications are, to decide whether reusing a past resume is worth building (#58). Read-only and
// makes no model call: it reads the database in a read-only session, embeds requirement lines with the app's local
// model (lib/embeddings.ts), and renders resumes with the app's PDF code.
// Each posting's first application is compared with every earlier application for another posting: how many of the
// new posting's stored requirements have a close match among the old one's, and how the old resume scores against
// the new posting's stored ATS keywords next to the resume actually written. Later writes for the same posting only
// measure how much a full write's score varies. The report gives counts and scores only, labelled by index.
// Usage: node --no-warnings --import ./scripts/ts-register.mjs scripts/eval-reuse.mjs
import { mkdir, writeFile } from "node:fs/promises"

import pg from "pg"
import { extractText } from "unpdf"

import { eitherOr, haystack, has, isScreenable, mentions, normalize } from "../lib/ats-keywords.ts"
import { embed } from "../lib/embeddings.ts"
import { renderResume } from "../lib/pdf/documents.tsx"

// A posting pair is close when this share of the new posting's requirements are matched, and partial from the next.
const CLOSE_SHARE = 0.8
const PARTIAL_SHARE = 0.5
const BANDS = ["close", "partial", "far"]
const QUANTILES = [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1]

// Generic requirement lines, not anyone's data, to set the cutoff for a matched requirement. Same: one requirement
// said two ways. Different: two requirements a posting could list side by side, mostly from the same field.
const same = [
  ["5+ years of React", "Strong professional experience building with React"],
  ["Proficiency in TypeScript", "Writes production TypeScript daily"],
  ["Experience with PostgreSQL", "Hands-on work with Postgres databases"],
  ["Bachelor's degree in Computer Science or related field", "BS in computer science or equivalent"],
  ["Must be authorized to work in the US", "US work authorization required"],
  ["Experience with AWS cloud services", "Has built and run services on Amazon Web Services"],
  ["Familiarity with CI/CD pipelines", "Experience setting up continuous integration and deployment"],
  ["Strong written and verbal communication", "Communicates clearly in writing and in person"],
  ["Experience building REST APIs", "Designs and implements RESTful web services"],
  ["Remote, within US time zones", "Fully remote role, US hours"],
  ["Experience with Node.js backends", "Has built server-side applications in Node"],
  ["3+ years of professional software engineering", "At least three years working as a software engineer"],
]
const different = [
  ["5+ years of React", "5+ years of Angular"],
  ["Proficiency in TypeScript", "Proficiency in Go"],
  ["Experience with PostgreSQL", "Experience with Kubernetes"],
  ["Bachelor's degree in Computer Science or related field", "Must be authorized to work in the US"],
  ["Experience with AWS cloud services", "Experience with mobile app development"],
  ["Familiarity with CI/CD pipelines", "Familiarity with design systems"],
  ["Strong written and verbal communication", "Strong SQL skills"],
  ["Experience building REST APIs", "Experience building data pipelines"],
  ["Remote, within US time zones", "On-site in London three days a week"],
  ["Experience with Node.js backends", "Experience with machine learning models"],
  ["3+ years of professional software engineering", "Experience leading a team of engineers"],
  ["Experience with accessibility and WCAG", "Experience with payments and billing systems"],
]

const db = new pg.Pool({
  connectionString: process.env.DATABASE_URL ?? "postgres://provenfit:provenfit@localhost:7587/provenfit",
  options: "-c default_transaction_read_only=on",
})
const rows = async (sql) => (await db.query(sql)).rows
const llmCalls = async () => Number((await rows("select count(*) from llm_calls"))[0].count)

const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0)
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN)
const quantile = (xs, q) => {
  if (!xs.length) return NaN
  const s = [...xs].sort((a, b) => a - b)
  const at = (s.length - 1) * q
  return s[Math.floor(at)] + (s[Math.ceil(at)] - s[Math.floor(at)]) * (at - Math.floor(at))
}
const fixed = (x, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : "n/a")
const count = (xs, f) => xs.filter(f).length

/**
 * Two cutoffs from the calibration pairs, each halfway between the scores it splits. Balanced puts the fewest pairs
 * on the wrong side. Strict is the lowest that matches no different pair: reusing a resume for a requirement it
 * does not address costs more than writing one that was not needed.
 */
async function calibrate() {
  const score = async (pairs) => {
    const vectors = await embed(pairs.flat(), "RETRIEVAL_QUERY")
    return pairs.map((_, i) => dot(vectors[2 * i], vectors[2 * i + 1]))
  }
  const [yes, no] = [await score(same), await score(different)]
  const sorted = [...yes, ...no].sort((a, b) => a - b)
  const errors = (cutoff) => count(yes, (s) => s < cutoff) + count(no, (s) => s >= cutoff)
  const cutoffs = sorted.slice(1).map((s, i) => (sorted[i] + s) / 2)
  const balanced = cutoffs.reduce((best, c) => (errors(c) < errors(best) ? c : best))
  const strict = cutoffs.find((c) => no.every((s) => s < c))
  return { yes, no, balanced, strict, errors }
}

// A copy of the scorer in lib/ats.ts, whose score() is not exported, and whose exported scoreResume also asks a
// model which missing keywords the profile shows. That answer feeds only the ceiling and the missing list, never
// the score, so the score here is the app's: keyword weight found in the PDF text, plus the five parse checks.
const KEYWORD_POINTS = 85
const CHECK_POINTS = 15
const WEIGHT = { must: 2, nice: 1 }
const HEADINGS = ["summary", "experience", "skills", "education"]
const TITLE_NOISE = new Set(
  "senior sr junior jr mid level i ii iii iv remote and or of the for with a an in at to".split(" ")
)

function checks({ raw, pages }, profile, job) {
  const norm = normalize(raw)
  const lines = raw.split("\n").map((l) => l.trim().toLowerCase())
  const digits = profile.phone.replace(/\D/g, "")
  const titleWords = normalize(job.title.replace(/\([^)]*\)/g, " "))
    .split(/[\s,/|]+/)
    .filter((w) => /[a-z]/.test(w) && w.length > 1 && !TITLE_NOISE.has(w) && !normalize(job.company).includes(w))
  return [
    raw.replace(/\s/g, "").length >= 200,
    Boolean(profile.email) &&
      raw.toLowerCase().includes(profile.email.toLowerCase()) &&
      Boolean(digits) &&
      raw.replace(/\D/g, "").includes(digits),
    titleWords.every((w) => has({ raw: raw.toLowerCase(), norm }, w)),
    HEADINGS.every((h) => lines.some((l) => l === h || l.startsWith(`${h} `))),
    pages <= 1,
  ]
}

function atsScore(pdf, profile, job, keywords) {
  const text = haystack(pdf.raw)
  const weight = (ks) => ks.reduce((sum, k) => sum + WEIGHT[k.importance], 0)
  const passed = count(checks(pdf, profile, job), Boolean)
  return Math.round(
    (KEYWORD_POINTS * weight(keywords.filter((k) => mentions(text, k)))) / weight(keywords) + (CHECK_POINTS * passed) / 5
  )
}

const callsBefore = await llmCalls()

const [profileRow] = await rows("select profile, preferences, resume_file_name, built_at from profile where id = 1")
const chunks = await rows(
  "select id, kind, title, header, context, text, experience_index, status, source, note, updated_at from chunks where status <> 'retired' order by kind, experience_index nulls last, id"
)
// As store.knowledgeBase() builds it, without vectors, which rendering never reads.
const kb = {
  profile: profileRow.profile,
  preferences: profileRow.preferences,
  resumeFileName: profileRow.resume_file_name,
  builtAt: profileRow.built_at.toISOString(),
  chunks: chunks.map(({ experience_index, updated_at, ...c }) => ({
    ...c,
    ...(experience_index !== null && { experienceIndex: experience_index }),
    updatedAt: updated_at.toISOString(),
    vector: [],
  })),
}
const applications = (await rows("select doc from applications order by created_at, id")).map((r) => r.doc)
const jobs = new Map(
  (await rows("select id, requirements, ats_terms from jobs where id in (select doc->'job'->>'id' from applications)")).map(
    (j) => [j.id, j]
  )
)
// Applications record no facts version. A change to any fact the writer can read starts a new one, so two
// applications share a version when no such change happened between them. Past-application history is not a fact.
const factChanges = (
  await rows(
    "select created_at from chunk_events where coalesce(after->>'kind', before->>'kind') <> 'history' order by created_at"
  )
).map((r) => r.created_at.getTime())
const versionAt = (app) => count(factChanges, (t) => t <= new Date(app.createdAt).getTime())

const postingIds = [...new Set(applications.map((a) => a.job.id))]
const postingIndex = new Map(postingIds.map((id, i) => [id, i + 1]))
const label = (app) => `A${applications.indexOf(app) + 1} (P${postingIndex.get(app.job.id)})`

const calibration = await calibrate()

// One vector per requirement line, embedded as the app embeds requirement lines for retrieval.
const requirements = new Map()
for (const id of postingIds) {
  const texts = jobs.get(id)?.requirements?.requirements.map((r) => r.text) ?? []
  if (texts.length) requirements.set(id, await embed(texts, "RETRIEVAL_QUERY"))
}

/** Each of the new posting's requirements' best cosine against the old posting's requirements. */
const bestMatches = (newId, oldId) =>
  requirements.get(newId).map((v) => Math.max(...requirements.get(oldId).map((w) => dot(v, w))))
const shareAt = (best, cutoff) => count(best, (b) => b >= cutoff) / best.length
const band = (share) => (share >= CLOSE_SHARE ? "close" : share >= PARTIAL_SHARE ? "partial" : "far")

// Each resume is rendered once with today's profile and scored against any posting's keywords from its text.
const pdfs = new Map()
async function pdfOf(app) {
  if (!pdfs.has(app.id)) {
    const { buffer, pages } = await renderResume(kb, app)
    const raw = await extractText(new Uint8Array(buffer), { mergePages: true }).then((r) => r.text)
    pdfs.set(app.id, { raw, pages })
  }
  return pdfs.get(app.id)
}
const keywordsOf = (jobId) => {
  const terms = jobs.get(jobId)?.ats_terms
  return terms?.length ? eitherOr(terms.filter(isScreenable)) : null
}
const scoreOn = async (resumeApp, postingApp) =>
  atsScore(await pdfOf(resumeApp), kb.profile, postingApp.job, keywordsOf(postingApp.job.id))

// How much a full write's score varies: the spread of rescored writes for the same posting around their mean.
const writes = Map.groupBy(applications, (a) => a.job.id)
const deviations = []
for (const [jobId, apps] of writes) {
  if (apps.length < 2 || !keywordsOf(jobId)) continue
  const scores = await Promise.all(apps.map((a) => scoreOn(a, a)))
  deviations.push(...scores.map((s) => s - mean(scores)))
}
const noise = Math.sqrt(mean(deviations.map((d) => d * d)))
const repeated = count([...writes].filter(([id]) => keywordsOf(id)), ([, apps]) => apps.length > 1)

// A posting's first application against every earlier application for another posting. Per old posting, its
// latest write counts, from the same facts version when one exists.
const firsts = applications.filter((a, i) => !applications.slice(0, i).some((e) => e.job.id === a.job.id))
const postings = []
for (const app of firsts) {
  const i = applications.indexOf(app)
  if (!requirements.has(app.job.id)) {
    postings.push({ app, skipped: "no stored requirements" })
    continue
  }
  const olderByPosting = Map.groupBy(
    applications.slice(0, i).filter((e) => e.job.id !== app.job.id && requirements.has(e.job.id)),
    (e) => e.job.id
  )
  const candidates = [...olderByPosting].map(([jobId, olds]) => {
    const sameVersion = olds.filter((o) => versionAt(o) === versionAt(app))
    return { old: (sameVersion.length ? sameVersion : olds).at(-1), best: bestMatches(app.job.id, jobId) }
  })
  if (!candidates.length) {
    postings.push({ app, skipped: "no earlier application for another posting" })
    continue
  }
  const entry = { app, candidates }
  if (keywordsOf(app.job.id)) {
    entry.written = await scoreOn(app, app)
    // The best any earlier resume of the same facts version does on this posting, whatever its requirements.
    const sameVersion = applications.slice(0, i).filter((e) => e.job.id !== app.job.id && versionAt(e) === versionAt(app))
    entry.bestOld = sameVersion.length ? Math.max(...(await Promise.all(sameVersion.map((o) => scoreOn(o, app))))) : undefined
    for (const c of candidates) c.reused = await scoreOn(c.old, app)
  }
  postings.push(entry)
}
const compared = postings.filter((p) => p.candidates)

/** The nearest earlier posting at a cutoff: the most requirements matched, then the highest mean best cosine. */
const nearestAt = (p, cutoff) =>
  p.candidates
    .map((c) => ({ ...c, share: shareAt(c.best, cutoff), meanBest: mean(c.best) }))
    .sort((x, y) => y.share - x.share || y.meanBest - x.meanBest)[0]

const callsAfter = await llmCalls()
await db.end()

// Report: indices and numbers only.
const tolerance = Math.max(1, Math.round(noise))
const histogram = (xs, edges) =>
  edges.slice(0, -1).map((lo, k) => {
    const last = k === edges.length - 2
    const hi = edges[k + 1]
    return `| ${fixed(lo)} to ${last ? "1.00" : `<${fixed(hi)}`} | ${count(xs, (x) => x >= lo && (last ? x <= hi : x < hi))} |`
  })
const quantileTable = (columns) =>
  QUANTILES.map(
    (q) => `| ${q === 0 ? "min" : q === 1 ? "max" : `p${q * 100}`} | ${columns.map((xs) => fixed(quantile(xs, q))).join(" | ")} |`
  )
const allPairs = compared.flatMap((p) => p.candidates)

function cutoffSection(name, cutoff) {
  const near = compared.map((p) => ({ p, n: nearestAt(p, cutoff) }))
  const shares = near.map(({ n }) => n.share)
  const scoredRows = near.filter(({ p }) => p.written !== undefined)
  const atsLine = (b) => {
    const r = scoredRows.filter(({ n }) => band(n.share) === b)
    const gap = r.map(({ p, n }) => n.reused - p.written)
    return `| ${b} | ${count(shares, (s) => band(s) === b)} | ${r.length} | ${fixed(mean(r.map(({ p }) => p.written)), 1)} | ${fixed(mean(r.map(({ n }) => n.reused)), 1)} | ${fixed(quantile(gap, 0.5), 1)} | ${count(gap, (g) => g >= -tolerance)} |`
  }
  return [
    `### ${name} cutoff: a requirement is matched at cosine ${fixed(cutoff, 3)} or more`,
    ``,
    `Share of each posting's requirements matched by its nearest earlier posting:`,
    ``,
    `| Share | Postings |`,
    `|---|---|`,
    ...histogram(shares, [0, 0.2, 0.4, 0.5, 0.6, 0.8, 1]),
    ``,
    `| Quantile | Nearest: share matched | Nearest: mean best cosine | All earlier pairs: share matched |`,
    `|---|---|---|---|`,
    ...quantileTable([shares, near.map(({ n }) => n.meanBest), allPairs.map((c) => shareAt(c.best, cutoff))]),
    ``,
    `Old resume of the nearest posting, scored on the new posting, next to the resume actually written. "Within noise" counts postings where it scores no more than ${tolerance} points below.`,
    ``,
    `| Band | Postings | With ATS keywords | Written resume | Old resume | Median old minus written | Within noise |`,
    `|---|---|---|---|---|---|---|`,
    ...BANDS.map(atsLine),
    ``,
    `| Posting | Nearest | Same version | Share | Mean best | Band | Written ATS | Old ATS |`,
    `|---|---|---|---|---|---|---|---|`,
    ...near.map(
      ({ p, n }) =>
        `| ${label(p.app)} | ${label(n.old)} | ${versionAt(n.old) === versionAt(p.app) ? "yes" : "no"} | ${fixed(n.share)} | ${fixed(n.meanBest, 3)} | ${band(n.share)} | ${p.written ?? ""} | ${n.reused ?? ""} |`
    ),
    ``,
  ]
}

const withAts = compared.filter((p) => p.bestOld !== undefined)
const bestGap = withAts.map((p) => p.bestOld - p.written)
const skipped = Map.groupBy(
  postings.filter((p) => p.skipped),
  (p) => p.skipped
)
const versions = new Set(applications.map(versionAt))

const lines = [
  `# Issue 58: how alike past applications are`,
  ``,
  `Run ${new Date().toISOString()} by \`scripts/eval-reuse.mjs\`. Read-only; no model calls.`,
  ``,
  `## Data`,
  ``,
  `- ${applications.length} applications for ${postingIds.length} postings. ${applications.length - firsts.length} are later writes for a posting that already had one (eval runs); they only set the noise level below. Everything else counts each posting once, by its first application.`,
  `- ${requirements.size} postings have stored requirements (${[...requirements.values()].reduce((s, v) => s + v.length, 0)} lines); ${count(postingIds, keywordsOf)} have stored ATS keywords.`,
  `- ${compared.length} postings have an earlier application for another posting with requirements; ${withAts.length} of them also have ATS keywords. Skipped: ${[...skipped].map(([why, ps]) => `${ps.length} with ${why}`).join(", ") || "none"}.`,
  `- \`llm_calls\` rows: ${callsBefore} before, ${callsAfter} after.`,
  ``,
  `## Facts version`,
  ``,
  `Applications do not store the facts version they were written from, so it is inferred from \`chunk_events\`: ${factChanges.length} changes to facts other than past-application history. Two applications share a version when no change falls between them. The applications span ${versions.size} inferred versions. The old resume is taken from the same version when one exists.`,
  ``,
  `## Noise in a full write`,
  ``,
  `${repeated} postings were written more than once. Rescored the same way, a write's ATS score sits ${fixed(noise, 1)} points from its posting's mean (root mean square over ${deviations.length} writes). A reused resume within ${tolerance} points of the written one is within that noise.`,
  ``,
  `## Requirement match cutoff`,
  ``,
  `Cosines are from nomic-embed-text with RETRIEVAL_QUERY, as the app embeds requirement lines. Calibrated on ${same.length} generic same-meaning pairs (${fixed(Math.min(...calibration.yes), 3)} to ${fixed(Math.max(...calibration.yes), 3)}) and ${different.length} generic different-requirement pairs (${fixed(Math.min(...calibration.no), 3)} to ${fixed(Math.max(...calibration.no), 3)}), written into the script. The ranges overlap, so no cutoff is clean:`,
  ``,
  `- **Strict, ${fixed(calibration.strict, 3)}**: the lowest that matches no different pair. It misses ${count(calibration.yes, (s) => s < calibration.strict)} of ${same.length} same-meaning pairs. This is the one to start from: a false match reuses a resume for a requirement it does not address.`,
  `- **Balanced, ${fixed(calibration.balanced, 3)}**: fewest pairs on the wrong side (${calibration.errors(calibration.balanced)}).`,
  ``,
  `A posting pair is **close** when at least ${CLOSE_SHARE * 100}% of the new posting's requirements are matched, **partial** from ${PARTIAL_SHARE * 100}%, and **far** below that.`,
  ``,
  `## Nearest earlier posting`,
  ``,
  ...cutoffSection("Strict", calibration.strict),
  ...cutoffSection("Balanced", calibration.balanced),
  `## Best earlier resume, whatever its requirements`,
  ``,
  `An upper bound on any similarity measure: for each posting, the best ATS score any earlier resume from the same facts version gets on it, next to the resume written. ${withAts.length} postings.`,
  ``,
  `| Quantile | Best old minus written |`,
  `|---|---|`,
  ...quantileTable([bestGap]),
  ``,
  `Within noise (${tolerance} points) or better: ${count(bestGap, (g) => g >= -tolerance)} of ${withAts.length}. At least as good: ${count(bestGap, (g) => g >= 0)}.`,
  ``,
  `| Posting | Written ATS | Best old ATS | Earlier resumes tried |`,
  `|---|---|---|---|`,
  ...withAts.map(
    (p) =>
      `| ${label(p.app)} | ${p.written} | ${p.bestOld} | ${count(applications.slice(0, applications.indexOf(p.app)), (e) => e.job.id !== p.app.job.id && versionAt(e) === versionAt(p.app))} |`
  ),
]

await mkdir(new URL("../.audit/", import.meta.url), { recursive: true })
await writeFile(new URL("../.audit/eval-reuse.md", import.meta.url), `${lines.join("\n")}\n`)
console.log(lines.join("\n"))
console.log(`\nWritten to .audit/eval-reuse.md. llm_calls ${callsBefore} before, ${callsAfter} after.`)
