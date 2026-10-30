// Fills a scratch database with the fictional Jordan Rivera fixture, for reviewing the interface without real data:
// the profile and facts, two finished searches with reviewed and unreviewed postings, a few marks, and three
// applications, one of them with warnings. Nothing calls a model; every review, letter and ATS score is written here.
// It drops and recreates the database DATABASE_URL names, so it refuses the default provenfit database.
// Usage: DATABASE_URL=postgres://provenfit:provenfit@localhost:7621/provenfit_review \
//   node --no-warnings --import ./scripts/ts-register.mjs scripts/seed-fixture-db.mjs [full|profile|empty] [--running] [--drop]
//   full     everything above (the default)
//   profile  the profile and facts only, so Find jobs shows its first-search state
//   empty    the schema only, so every page shows its empty state
//   --running  also stage a search task that is still running, part way through reviewing
//   --drop     drop the database and stop
import { readFile } from "node:fs/promises"
import { parseArgs } from "node:util"

import pg from "pg"

const {
  values: { running, drop },
  positionals: [mode = "full"],
} = parseArgs({
  allowPositionals: true,
  options: { running: { type: "boolean", default: false }, drop: { type: "boolean", default: false } },
})
if (!["full", "profile", "empty"].includes(mode)) throw new Error(`Unknown mode ${mode}: use full, profile or empty`)
if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL to a scratch database")
const target = new URL(process.env.DATABASE_URL)
const name = target.pathname.slice(1)
if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error(`Database name ${name} must be lowercase letters, digits and _`)
if (name === "provenfit") throw new Error("Refusing to recreate the provenfit database. Name a scratch one.")

const adminUrl = new URL(target)
adminUrl.pathname = "/postgres"
const admin = new pg.Client({ connectionString: adminUrl.href })
await admin.connect()
await admin.query(`drop database if exists ${name} with (force)`)
if (drop) {
  await admin.end()
  console.log(`dropped ${name}`)
  process.exit(0)
}
await admin.query(`create database ${name}`)
await admin.end()

// lib/db applies the app's schema on the first query.
const { query } = await import("../lib/db.ts")
const { EMBEDDING_DIMENSIONS, EMBEDDING_MODEL } = await import("../lib/embedding-config.ts")
await query("select 1")
if (mode === "empty") done()

const { loadFixture } = await import("./search-eval/fixture.mjs")
await loadFixture(query, EMBEDDING_DIMENSIONS)
// The placeholder vectors are marked as the current model's, so the app does not download it to embed them again.
await query("update chunks set embedding_model = $1", [EMBEDDING_MODEL])
await query("update profile set embedding_model = $1", [EMBEDDING_MODEL])
if (mode === "profile") done()

const placeholder = `[1${",0".repeat(EMBEDDING_DIMENSIONS - 1)}]`
const { postings } = JSON.parse(await readFile("scripts/fixtures/search-eval/postings.json", "utf8"))
const ago = (hours) => new Date(Date.now() - hours * 3_600_000).toISOString()

const jobOf = (p) => ({
  id: p.source === "companies" ? `${p.ats}:${p.slug}:${p.id}` : `${p.source}:${p.id}`,
  source: p.source,
  title: p.title,
  company: p.company,
  location: p.location,
  remote: p.remote,
  url: p.url,
  description: p.description,
  tags: p.tags,
  salary: "",
  postedAt: p.postedAt,
})
const jobs = Object.fromEntries(postings.map((p) => [p.id, jobOf(p)]))
for (const job of Object.values(jobs))
  await query(
    `insert into jobs (id, memory_key, content_hash, source, posting, embedding, embedding_model)
     values ($1, $2, $1, $3, $4, $5, $6)`,
    [job.id, `${job.title}|${job.company}`.toLowerCase(), job.source, job, placeholder, EMBEDDING_MODEL]
  )

const criteria = {
  query: "",
  location: "United States",
  remoteOnly: true,
  minScore: 60,
  sources: ["companies", "remotive", "himalayas", "jobicy", "remoteok", "arbeitnow"],
  includeSeen: false,
  onlyEligible: true,
}
const ELIGIBLE = "Hires in the United States"

const requirement = (requirement, status, evidence, note) => ({ requirement, ref: "", status, evidence, note })
const LEDGERLY = "exp-ledgerly-senior-frontend-engineer"
const BRIGHTPATH = "exp-brightpath-analytics-frontend-engineer"
const judgement = (score, verdict, summary, requirements, warnings) => ({
  score,
  verdict,
  summary,
  requirements,
  retrieved: requirements
    .flatMap((r) => r.evidence)
    .map((chunkId, i) => ({ chunkId, denseRank: i + 1, lexicalRank: i + 1, denseScore: 0.8, lexicalScore: 0.4, fused: 0.03 })),
  model: "fixture",
  provider: "fixture",
  ...(warnings && { warnings }),
})

// What a review of each posting said. A posting without one shows the Review button.
const reviews = {
  fx1: judgement(91, "strong", "Your Next.js billing migration and design system match this role almost line for line.", [
    requirement("5+ years with React and TypeScript", "met", [LEDGERLY, "skills-languages"], "Six years"),
    requirement("Owns a Next.js app end to end", "met", [LEDGERLY], "Billing dashboard migration"),
    requirement("Accessibility and performance budgets", "met", [BRIGHTPATH, LEDGERLY], "WCAG AA, CI budget"),
    requirement("Shipped data-heavy dashboards", "met", [BRIGHTPATH], "Real-time analytics"),
  ]),
  fx4: judgement(86, "strong", "You built and ran a 62-component design system that four teams adopted.", [
    requirement("Builds and maintains a component library", "met", [LEDGERLY], "62 components on Radix"),
    requirement("Documentation and adoption work", "partial", [LEDGERLY], "Adoption, no docs named"),
    requirement("Visual regression testing", "met", [LEDGERLY, "skills-testing"], "Playwright"),
    requirement("Figma tokens pipeline", "missing", [], "Not in your profile"),
  ]),
  fx7: judgement(82, "strong", "A design systems role at a payments company, close to your Ledgerly work.", [
    requirement("Senior frontend experience", "met", [LEDGERLY], "Senior at Ledgerly"),
    requirement("Design system ownership", "met", [LEDGERLY], "Ledgerly design system"),
    requirement("Mentoring engineers", "met", [LEDGERLY], "Three mid-level engineers"),
  ]),
  fx3: judgement(74, "good", "Strong React fit; healthcare compliance work is new to you.", [
    requirement("Senior React engineering", "met", [LEDGERLY], "Six years"),
    requirement("HIPAA or healthcare experience", "missing", [], "Not in your profile"),
    requirement("Testing culture", "met", ["skills-testing"], "Playwright, Vitest"),
  ]),
  fx12: judgement(
    79,
    "good",
    "Your D3 and real-time dashboard work fits a data visualization team.",
    [
      requirement("D3 or similar charting", "met", [BRIGHTPATH, "skills-data-and-visualization"], "D3 dashboards"),
      requirement("Large data rendering", "met", [BRIGHTPATH], "50,000-row tables at 60fps"),
    ],
    { "requirements-missing": "The requirement list could not be read, so this review read the whole posting instead." }
  ),
  fx13: judgement(58, "stretch", "Mostly frontend fit; the Node backend half is thin in your profile.", [
    requirement("React frontend", "met", [LEDGERLY], "Six years"),
    requirement("Node.js services in production", "partial", ["skills-frameworks"], "Listed as a skill only"),
    requirement("Postgres schema design", "missing", [], "Not in your work"),
  ]),
  fx17: judgement(31, "poor", "This role is Angular-first, and your work is all React.", [
    requirement("Senior Angular experience", "missing", [], "React only"),
    requirement("TypeScript", "met", ["skills-languages"], "Daily use"),
  ]),
}

function run({ id, createdAt, trigger, ids, reviewed, applications, openedAt }) {
  const ranked = ids.map((fx, i) => ({
    jobId: jobs[fx].id,
    denseRank: i + 1,
    lexicalRank: i + 1,
    similarity: 0.82 - i * 0.02,
    fused: 0.032 - i * 0.001,
    eligibility: ELIGIBLE,
  }))
  return {
    id,
    criteria,
    createdAt,
    status: "done",
    trigger,
    ...(openedAt && { openedAt }),
    titles: ["Senior Frontend Engineer", "Design Systems Engineer", "React Developer", "UI Engineer"],
    sources: [
      { source: "companies", count: 7 },
      { source: "remotive", count: 4 },
      { source: "himalayas", count: 6 },
      { source: "jobicy", count: 4 },
      { source: "remoteok", count: 0, error: "Remote OK answered 503 three times." },
      { source: "arbeitnow", count: 3 },
    ],
    hiddenSeen: 0,
    hiddenDecided: 1,
    hiddenIneligible: 4,
    hiddenClosed: 1,
    jobs: ids.map((fx) => jobs[fx]),
    ranked,
    judged: Object.fromEntries(reviewed.map((fx) => [jobs[fx].id, reviews[fx]])),
    applications: Object.fromEntries(Object.entries(applications).map(([fx, appId]) => [jobs[fx].id, appId])),
  }
}

const latest = run({
  id: "fixture-run-latest",
  createdAt: ago(2),
  trigger: "manual",
  ids: ["fx1", "fx4", "fx7", "fx12", "fx3", "fx6", "fx8", "fx10", "fx11", "fx13", "fx14", "fx16", "fx9", "fx17"],
  reviewed: ["fx1", "fx4", "fx7", "fx12", "fx3", "fx13", "fx17"],
  applications: { fx1: "fixture-app-quillstack", fx4: "fixture-app-lumen" },
})
// Under a day old, so the daily search is not due and the app does not start a live one when it boots.
const earlier = run({
  id: "fixture-run-daily",
  createdAt: ago(20),
  trigger: "scheduled",
  openedAt: ago(19),
  ids: ["fx7", "fx3", "fx6", "fx13"],
  reviewed: ["fx7", "fx3"],
  applications: { fx7: "fixture-app-cobalt" },
})
for (const r of [earlier, latest]) {
  await query("insert into runs (id, created_at, status, doc) values ($1, $2, $3, $4)", [r.id, r.createdAt, r.status, r])
  for (const job of r.jobs)
    await query(
      `update jobs set shown = true, first_seen_at = coalesce(first_seen_at, $2), last_seen_at = $2,
         times_seen = times_seen + 1, last_run_id = $3, score = coalesce($4, score), application_id = coalesce($5, application_id)
       where id = $1`,
      [job.id, r.createdAt, r.id, r.judged[job.id]?.score ?? null, r.applications[job.id] ?? null]
    )
  await query(
    `insert into llm_calls (run_id, purpose, provider, model, input_tokens, output_tokens, cache_read_tokens, latency_ms, ok, created_at)
     select $1, 'judge', 'fixture', 'fixture-smart', 6200, 540, 4100, 9800, true, $2 from generate_series(1, $3)`,
    [r.id, r.createdAt, Object.keys(r.judged).length]
  )
}
await query("insert into daily_search (id, enabled, criteria) values (1, true, $1)", [criteria])

const marks = [
  ["fx14", "ignored", ""],
  ["fx16", "unfit", "Staff level and on-site leadership expectations"],
]
for (const [fx, verdict, note] of marks)
  await query("update jobs set verdict = $2, verdict_note = nullif($3, ''), verdict_at = now() where id = $1", [
    jobs[fx].id,
    verdict,
    note,
  ])

const letter = (company, role, paragraphs) => ({
  greeting: `Dear ${company} hiring team,`,
  paragraphs: paragraphs.map(([text, citations]) => ({ text, citations })),
  closing: "Best regards,",
})
const resume = (headline, summary, skills) => ({
  headline,
  summary,
  skills,
  experience: [
    {
      experienceIndex: 0,
      roleId: LEDGERLY,
      bullets: [
        {
          text: "Led the migration of a 140-screen billing dashboard to Next.js App Router and React Server Components, cutting median page load from 3.8s to 1.2s.",
          citation: LEDGERLY,
        },
        {
          text: "Built and maintained a 62-component design system on Radix primitives and Tailwind CSS, adopted by four product teams.",
          citation: LEDGERLY,
        },
        {
          text: "Added Playwright visual regression tests and a CI performance budget, reducing UI regressions in production by 70%.",
          citation: LEDGERLY,
        },
      ],
    },
    {
      experienceIndex: 1,
      roleId: BRIGHTPATH,
      bullets: [
        {
          text: "Built real-time analytics dashboards with React, TypeScript, D3 and WebSockets for 9,000 daily users.",
          citation: BRIGHTPATH,
        },
        {
          text: "Partnered with design to reach WCAG 2.1 AA across the product, closing 140 accessibility issues.",
          citation: BRIGHTPATH,
        },
      ],
    },
  ],
  projectNames: ["Tidepool"],
})
const keyword = (term, importance, extra = {}) => ({ term, importance, quote: `${term} experience`, ...extra })
const atsChecks = [
  { id: "columns", label: "One column", ok: true, detail: "Text reads top to bottom." },
  { id: "headings", label: "Standard section headings", ok: true, detail: "Experience, Skills, Education." },
  { id: "contact", label: "Contact details on the page", ok: true, detail: "Email and phone found." },
  { id: "dates", label: "Dates in one format", ok: false, detail: "One role uses a season instead of a month." },
]

const applications = [
  {
    id: "fixture-app-quillstack",
    runId: latest.id,
    job: jobs.fx1,
    score: 91,
    status: "draft",
    createdAt: ago(1.5),
    docs: {
      coverLetter: letter("Quillstack", "Senior Frontend Engineer", [
        [
          "Quillstack's billing app is the kind of product I do my best work on: dense financial data that has to feel calm and fast. At Ledgerly I led the move of a 140-screen billing dashboard to Next.js App Router, cutting median page load from 3.8 seconds to 1.2.",
          [LEDGERLY],
        ],
        [
          "I care about accessibility and performance as budgets, not afterthoughts. At Brightpath I partnered with design to reach WCAG 2.1 AA, and at Ledgerly I put a performance budget into CI.",
          [BRIGHTPATH, LEDGERLY],
        ],
        ["I would love to bring that to Quillstack's small-business customers.", ["about-0"]],
      ]),
      resume: resume(
        "Senior Frontend Engineer, billing and data-heavy React apps",
        "Frontend engineer with six years building fast, accessible React applications for fintech. Led a Next.js migration that cut page load by two thirds. Builds design systems that product teams adopt.",
        ["TypeScript", "React", "Next.js", "Accessibility (WCAG)", "Web performance", "Playwright", "D3"]
      ),
      keywordsCovered: ["React", "TypeScript", "Next.js", "accessibility", "performance"],
    },
    evidence: [LEDGERLY, BRIGHTPATH, "skills-languages", "about-0"],
    model: "fixture",
    claimCheck: {
      checkedAt: ago(1.4),
      model: "fixture",
      unsupported: [
        {
          location: "Cover letter, paragraph 3",
          claim: "small-business customers",
          reason: "Your facts do not mention small-business customers.",
        },
      ],
      revisedFrom: 2,
    },
    ats: {
      score: 78,
      ceiling: 88,
      matched: [
        keyword("React", "must", { sections: ["skills", "experience"] }),
        keyword("TypeScript", "must", { sections: ["skills", "experience"] }),
        keyword("Next.js", "must", { sections: ["skills", "experience"] }),
        keyword("Accessibility", "must", { sections: ["skills"], work: BRIGHTPATH }),
        keyword("Dashboards", "nice", { sections: ["experience"] }),
      ],
      missing: [
        keyword("Performance budgets", "must", { inProfile: true, support: LEDGERLY, points: 6 }),
        keyword("Invoicing", "nice", { inProfile: false, points: 2 }),
        keyword("GraphQL", "nice", { inProfile: true, support: "skills-data-and-visualization", points: 2 }),
      ],
      checks: atsChecks,
      scoredAt: new Date(Date.now() + 60_000).toISOString(),
    },
    warnings: {
      "claims-unchecked": "The claim check on the cover letter timed out after 60 seconds.",
      "ats-missing": "The posting's ATS keywords could not be read, so the score uses an earlier list.",
    },
  },
  {
    id: "fixture-app-lumen",
    runId: latest.id,
    job: jobs.fx4,
    score: 86,
    status: "applied",
    statusChangedAt: ago(1),
    createdAt: ago(1.8),
    docs: {
      coverLetter: letter("Lumen Ledger", "Design Systems Engineer", [
        [
          "I built the Ledgerly design system from the first button to 62 components that four product teams ship with every day.",
          [LEDGERLY],
        ],
        ["Visual regression tests in Playwright kept it honest as it grew.", [LEDGERLY, "skills-testing"]],
      ]),
      resume: resume(
        "Design Systems Engineer",
        "Frontend engineer who builds design systems teams adopt. Six years of React and TypeScript in fintech.",
        ["Design systems", "React", "Radix UI", "Tailwind CSS", "Playwright"]
      ),
      keywordsCovered: ["design system", "Radix", "visual regression"],
    },
    evidence: [LEDGERLY, "skills-testing"],
    model: "fixture",
    claimCheck: { checkedAt: ago(1.7), model: "fixture", unsupported: [] },
    ats: {
      score: 92,
      ceiling: 92,
      matched: [
        keyword("Design systems", "must", { sections: ["skills", "experience"] }),
        keyword("React", "must", { sections: ["skills", "experience"] }),
        keyword("Radix", "nice", { sections: ["skills"] }),
      ],
      missing: [keyword("Figma", "nice", { inProfile: false, points: 3 })],
      checks: atsChecks.map((c) => ({ ...c, ok: true })),
      scoredAt: new Date(Date.now() + 60_000).toISOString(),
    },
  },
  {
    id: "fixture-app-cobalt",
    runId: earlier.id,
    job: jobs.fx7,
    score: 82,
    status: "interviewing",
    statusChangedAt: ago(10),
    createdAt: ago(19.5),
    docs: {
      coverLetter: letter("Cobalt Harbor", "Senior Frontend Engineer, Design Systems", [
        ["Cobalt Harbor's design systems team is where my Ledgerly work points next.", [LEDGERLY]],
      ]),
      resume: resume("Senior Frontend Engineer, design systems", "Six years of React in fintech.", ["React", "Design systems"]),
      keywordsCovered: ["design systems"],
    },
    evidence: [LEDGERLY],
    model: "fixture",
  },
]
for (const app of applications)
  await query("insert into applications (id, run_id, created_at, doc) values ($1, $2, $3, $4)", [
    app.id,
    app.runId,
    app.createdAt,
    { ...app, revision: 1 },
  ])

if (running) await stageRunningSearch()
done()

/**
 * A search task part way through reviewing: boards read, postings ranked, two of six reviewed. Its heartbeat is set
 * a day ahead, so the app does not fail it as a task whose process died.
 */
async function stageRunningSearch() {
  const taskId = "fixture-task-search"
  const runId = "fixture-run-live"
  const ids = ["fx1", "fx4", "fx7", "fx12", "fx3", "fx6"]
  const live = {
    ...run({ id: runId, createdAt: ago(0.03), trigger: "manual", ids, reviewed: ["fx1", "fx4"], applications: {} }),
    status: "running",
  }
  await query(
    `insert into tasks (id, kind, subject, status, input, created_at, heartbeat_at, deadline_at)
     values ($1, 'search', 'search', 'running', $2, now() - interval '108 seconds', now() + interval '1 day', now() + interval '1 day')`,
    [taskId, { criteria }]
  )
  await query("insert into runs (id, created_at, status, doc, task_id) values ($1, $2, 'running', $3, $4)", [
    runId,
    live.createdAt,
    live,
    taskId,
  ])
  const events = [
    ["started", { kind: "search" }],
    ["run", { runId, criteria }],
    ["stage", { stage: "fetch", status: "done", detail: "24 postings from 6 sources" }],
    ["sources", { results: live.sources }],
    ["eligibility", { hidden: 4, home: "United States" }],
    ["stage", { stage: "embed", status: "done", detail: "20 postings" }],
    ["stage", { stage: "rank", status: "done", detail: "Top 6 of 20" }],
    ["ranked", { jobs: live.jobs, ranked: live.ranked }],
    ["stage", { stage: "judge", status: "running", detail: "Reviewing 3 of 6" }],
    ["judged", { jobId: jobs.fx1.id, judgement: reviews.fx1 }],
    ["usage", { inputTokens: 6200, outputTokens: 540, costUsd: 0.027 }],
    ["judged", { jobId: jobs.fx4.id, judgement: reviews.fx4 }],
    ["usage", { inputTokens: 6100, outputTokens: 520, costUsd: 0.026 }],
    ["judging", { jobId: jobs.fx7.id }],
  ]
  for (const [i, [type, payload]] of events.entries())
    await query(
      "insert into task_events (task_id, seq, type, payload, at) values ($1, $2, $3, $4, now() - make_interval(secs => $5))",
      [taskId, i + 1, type, payload, 108 - i * 7]
    )
}

function done() {
  console.log(`seeded ${name} (${mode}${running ? ", running search" : ""})`)
  process.exit(0)
}
