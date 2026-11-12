// End-to-end check against a running server and Postgres: ingest, incremental re-ingest, chat edits, retrieve,
// search, rerank, requirement-level review, job memory, embedding cache, tracing, grounded writing, history facts,
// and PDFs. Uses the fictional fixture resume,
// then restores every table to how it was. Usage: node scripts/verify.mjs [baseUrl]
import assert from "node:assert/strict"
import { mkdir, readFile, writeFile } from "node:fs/promises"
import pg from "pg"

import { followTask } from "./follow-task.mjs"

const base = process.argv[2] ?? "http://localhost:7586"
const db = new pg.Pool({ connectionString: process.env.DATABASE_URL ?? "postgres://provenfit:provenfit@localhost:7587/provenfit" })
const tables = {
  profile: "id, profile, preferences, resume_file_name, embedding_model, built_at",
  chunks:
    "id, kind, title, header, context, text, experience_index, embedding, status, source, note, content_hash, embedding_model, created_at, updated_at",
  chunk_events: "*",
  chat_messages: "*",
  chat_conversations: "*",
  sources: "*",
  jobs: "*",
  runs: "*",
  applications: "*",
  llm_calls: "*",
  // Stored reviews, claim verdicts and keyword support keep only the current facts' rows, so the fixture's would
  // replace yours. task_events follows tasks, which it references.
  judgements: "*",
  claim_verdicts: "*",
  ats_support: "*",
  tasks: "*",
  task_events: "*",
}
const report = { base, startedAt: new Date().toISOString(), checks: [] }
const pass = (name, detail) => {
  report.checks.push({ name, ok: true, detail })
  console.log(`PASS ${name}: ${detail}`)
}

async function search(criteria) {
  const response = await fetch(`${base}/api/search`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(criteria),
  })
  const { events } = await followTask(base, response)
  const of = (type) => events.filter((e) => e.type === type)
  const stage = (id) => events.filter((e) => e.type === "stage" && e.stage === id).at(-1)
  return { events, of, stage }
}

await db.query("create schema if not exists verify_backup")
const leftover = await db.query("select table_name from information_schema.tables where table_schema = 'verify_backup'")
if (leftover.rows.length) throw new Error(`verify_backup still holds ${leftover.rows.map((r) => r.table_name).join(", ")} from a run that did not finish restoring. Restore those tables by hand before running verify again.`)
for (const [table, columns] of Object.entries(tables)) {
  await db.query(`drop table if exists verify_backup.${table}`)
  await db.query(`create table verify_backup.${table} as select ${columns} from public.${table}`)
}
try {
  await db.query("update jobs set shown = false")
  await db.query("truncate profile, chunks, chunk_events, chat_messages, chat_conversations, sources")

  const pdf = await readFile(new URL("./fixtures/sample-resume.pdf", import.meta.url))
  // The upload runs as a task whose result is the change summary; the facts are read back once it ends.
  const upload = async () => {
    const form = new FormData()
    form.append("resume", new Blob([pdf], { type: "application/pdf" }), "sample-resume.pdf")
    const { result } = await followTask(base, await fetch(`${base}/api/profile`, { method: "POST", body: form }))
    const kb = await (await fetch(`${base}/api/profile`)).json()
    return { summary: result.summary, kb }
  }
  let t = performance.now()
  await upload()
  const saved = await fetch(`${base}/api/profile`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      about: "I love turning complex financial data into calm, fast interfaces.\n\nI want a remote team that cares about craft and accessibility.",
      desiredRoles: ["Senior Frontend Engineer", "Design Systems Engineer"],
      locations: ["United States"],
      remoteOnly: true,
      seniority: "Senior",
      workAuthorization: "US citizen",
      salaryNote: "",
    }),
  }).then((r) => r.json())
  assert.ok(!saved.error, saved.error)
  assert.deepEqual(saved.summary.updated, [], "saving preferences touches no resume fact")
  const kb = saved.kb
  assert.equal(kb.profile.name, "Jordan Rivera", "name extracted from the PDF")
  assert.equal(kb.profile.experience.length, 3, "three roles extracted")
  const kinds = new Set(kb.chunks.map((c) => c.kind))
  for (const kind of ["summary", "experience", "project", "skills", "education", "about", "preferences"]) {
    assert.ok(kinds.has(kind), `chunk kind ${kind} present`)
  }
  const { rows: stored } = await db.query("select count(*)::int as n, count(*) filter (where context <> '')::int as ctx from chunks")
  assert.equal(stored[0].n, kb.chunks.length, "every chunk is stored in Postgres with its vector")
  const { rows: indexes } = await db.query("select indexname from pg_indexes where tablename = 'chunks'")
  for (const name of ["chunks_embedding_hnsw", "chunks_tsv_gin"]) assert.ok(indexes.some((i) => i.indexname === name), `${name} exists`)
  pass("ingest", `${kb.chunks.length} chunks in Postgres with HNSW and GIN indexes, ${Math.round(performance.now() - t)}ms`)
  const roleId = (i) => kb.chunks.find((c) => c.experienceIndex === i)?.id

  t = performance.now()
  const repeat = await upload()
  assert.equal(repeat.summary.added.length + repeat.summary.updated.length + repeat.summary.retired.length, 0, "the same resume again changes no fact")
  assert.equal(repeat.summary.embedded, 0, "and embeds nothing")
  assert.equal(repeat.kb.chunks.length, kb.chunks.length, "and keeps every fact")
  pass("incremental ingest", `${repeat.summary.unchanged} unchanged, 0 embedded, ${Math.round(performance.now() - t)}ms`)

  const chat = await fetch(`${base}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: "Add this as a fact: at Ledgerly I also ran the quarterly accessibility audit with an outside firm." }),
  })
  const chatEvents = (await chat.text()).trim().split("\n").map((l) => JSON.parse(l))
  assert.equal(chatEvents.filter((e) => e.type === "error").length, 0, JSON.stringify(chatEvents.filter((e) => e.type === "error")))
  assert.ok(chatEvents.some((e) => e.type === "changed"), "the chat wrote to the knowledge base")
  const { rows: chatFacts } = await db.query("select id from chunks where source = 'chat' and status <> 'retired' and text ilike '%audit%'")
  assert.ok(chatFacts.length >= 1, "the fact from chat is stored and searchable")
  const { rows: chatEventsLogged } = await db.query("select count(*)::int as n from chunk_events where source = 'chat'")
  assert.ok(chatEventsLogged[0].n >= 1, "the chat edit is in the history")
  const tools = chatEvents.filter((e) => e.type === "tool-call").map((e) => e.name)
  pass("chat edit", `tools ${tools.join(", ")}; wrote ${chatFacts.map((f) => f.id).join(", ")}`)
  const cards = chatEvents.filter((e) => e.type === "tool-result" && e.changes?.length).flatMap((e) => e.changes)
  assert.ok(cards.length >= 1, "the chat reply carries a change card for its edit")
  const card = cards.at(-1)
  const undone = await fetch(`${base}/api/knowledge/events/${card.id}/revert`, { method: "POST" })
  assert.ok(undone.ok, `undo accepted: ${await undone.clone().text()}`)
  const { rows: [afterUndo] } = await db.query("select status, text from chunks where id = $1", [card.chunkId])
  if (card.action === "added") assert.equal(afterUndo.status, "retired", "undoing an addition retires the fact")
  else assert.equal(afterUndo.text, card.before.text, "undoing an update restores the earlier text")
  const stale = await fetch(`${base}/api/knowledge/events/${card.id}/revert`, { method: "POST" })
  assert.equal(stale.status, 409, "an older change cannot be undone once a newer one exists")
  pass("undo", `${card.action} ${card.chunkId} undone; stale undo refused`)

  const retrieval = await (
    await fetch(`${base}/api/retrieve`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: "Has this person improved page load performance?" }),
    })
  ).json()
  assert.ok(!retrieval.error, retrieval.error)
  assert.equal(retrieval.hits[0].chunkId, roleId(0), "the Ledgerly role, which cut load from 3.8s to 1.2s, ranks first")
  pass("retrieve", `top hit ${retrieval.hits[0].chunkId}, dense #${retrieval.hits[0].denseRank}, lexical #${retrieval.hits[0].lexicalRank}`)

  t = performance.now()
  const criteria = {
    query: "frontend engineer",
    location: "United States",
    remoteOnly: true,
    minScore: 60,
    sources: ["remotive", "himalayas", "jobicy", "remoteok", "arbeitnow"],
    includeSeen: false,
  }
  const first = await search(criteria)
  const runId = first.of("run")[0].runId
  const sources = first.of("sources")[0].results
  assert.ok(sources.some((s) => s.count > 0), "at least one board returned postings")
  pass("fetch", sources.map((s) => `${s.source}=${s.error ? "unavailable" : s.count}`).join(" "))
  const ranked = first.of("ranked")[0]
  assert.ok(ranked.ranked.length > 0, "postings ranked")
  const usLike = /united states|\bus\b|usa|america|worldwide|anywhere|global|remote/i
  for (const job of ranked.jobs) assert.ok(usLike.test(job.location), `location filter kept "${job.location}" for a United States search`)
  pass("rank", `${ranked.ranked.length} ranked, all US or worldwide`)

  const { rows: checked } = await db.query(
    "select posting_check->>'status' as status, count(*)::int as n from jobs where id = any($1) and posting_check is not null group by 1",
    [ranked.ranked.map((r) => r.jobId)]
  )
  assert.equal(checked.reduce((n, r) => n + r.n, 0), ranked.ranked.length, "every ranked posting had its link checked")
  assert.ok(!checked.some((r) => r.status === "closed"), "no closed posting reaches the ranked list")
  const closedLeftOut = first.of("closed")[0]?.hidden ?? 0
  pass("open postings", `${checked.map((r) => `${r.n} ${r.status}`).join(", ")}; ${closedLeftOut} closed left out`)
  const reranked = first.of("reranked")[0]
  assert.ok(reranked, `rerank ran: ${first.stage("rerank")?.detail}`)
  assert.ok(reranked.ranked.filter((r) => typeof r.rerank === "number").length >= ranked.ranked.length * 0.8, "most postings got a rerank score")
  pass("rerank", `top after rerank: ${reranked.ranked.slice(0, 3).map((r) => r.rerank).join(", ")}`)

  const judged = first.of("judged")
  assert.ok(judged.length >= 2, `at least two postings judged; failures: ${JSON.stringify(first.of("judge-failed"))}`)
  for (const j of judged) {
    assert.ok(j.judgement.perRequirement?.length >= 3, "each review searched per requirement")
    assert.ok(j.judgement.perRequirement.every((r) => r.hits.length > 0), "every requirement found candidate evidence")
  }
  const metWithEvidence = judged.flatMap((j) => j.judgement.requirements).filter((r) => r.status === "met" && r.evidence.length > 0)
  assert.ok(metWithEvidence.length >= 2, "reviews back their met requirements with cited chunks")
  pass(
    "judge",
    `${judged.map((j) => `${j.judgement.score}/${j.judgement.verdict}`).join(", ")}; ${judged[0].judgement.perRequirement.length} requirements searched in the first; by ${judged[0].judgement.provider}/${judged[0].judgement.model}`
  )
  assert.equal(first.of("done").length, 1, "run finished")
  pass("pipeline", `${first.events.length} events in ${Math.round((performance.now() - t) / 1000)}s`)

  const { rows: traces } = await db.query("select purpose, bool_or(ok) as ok from llm_calls where run_id = $1 group by purpose", [runId])
  const traced = new Map(traces.map((r) => [r.purpose, r.ok]))
  for (const purpose of ["rerank", "read-posting", "judge"]) assert.ok(traced.get(purpose), `a successful ${purpose} call is traced for the run`)
  pass("trace", [...traced.keys()].join(", "))

  const { rows: remembered } = await db.query("select memory_key from jobs where shown")
  const rememberedKeys = new Set(remembered.map((r) => r.memory_key))
  const memoryKey = (job) => `${job.company}|${job.title}`.toLowerCase().replace(/[^a-z0-9|]+/g, "")
  // A reviewed posting counts as seen (seenJobs in lib/pipeline.ts); the rest of the list may come back.
  const reviewedIds = new Set(judged.map((j) => j.jobId))
  const shownFirst = (reranked ?? ranked).jobs.filter((job) => reviewedIds.has(job.id))
  for (const job of shownFirst) assert.ok(rememberedKeys.has(memoryKey(job)), `"${job.title}" is remembered after being reviewed`)
  const second = await search(criteria)
  const again = second.of("ranked")[0]?.jobs ?? []
  const shownBefore = new Set(shownFirst.map(memoryKey))
  for (const job of again) assert.ok(!shownBefore.has(memoryKey(job)), `"${job.title}" was shown in the first search and must not come back`)
  const hidden = second.of("memory")[0].hidden
  assert.ok(hidden >= shownFirst.length * 0.8, `most of the ${shownFirst.length} jobs reviewed first were hidden (hid ${hidden})`)
  pass("memory", `${rememberedKeys.size} remembered; second search hid ${hidden} and showed ${again.length} new`)
  const cacheLine = second.stage("embed").detail
  const fromCache = Number(cacheLine.match(/(\d+) from the embedding cache/)?.[1] ?? 0)
  assert.ok(fromCache > 0, `second search reused cached embeddings: ${cacheLine}`)
  pass("embedding cache", cacheLine)

  // A search writes no application; the user asks for one, as here.
  assert.equal(first.of("application").length, 0, "the search wrote no application on its own")
  let applicationId
  {
    const best = judged.sort((a, b) => b.judgement.score - a.judgement.score)[0]
    const { result } = await followTask(
      base,
      await fetch(`${base}/api/applications`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ runId, jobId: best.jobId }),
      })
    )
    applicationId = result.applicationId
  }
  const { rows: apps } = await db.query("select doc from applications where id = $1", [applicationId])
  const application = apps[0].doc
  assert.equal(application.docs.resume.experience.length, 3, "no role dropped from the tailored resume")
  for (const role of application.docs.resume.experience) {
    assert.equal(role.roleId, roleId(role.experienceIndex), `role ${role.experienceIndex} is stored with its chunk id, so a later re-sort of the profile cannot move its bullets`)
    if (application.evidence.includes(role.roleId)) continue
    const original = kb.profile.experience[role.experienceIndex].bullets
    assert.deepEqual(role.bullets.map((b) => b.text), original, `role ${role.experienceIndex} was never shown to the writer, so it keeps its own bullets`)
  }
  const cited = application.docs.coverLetter.paragraphs.filter((p) => p.citations.length > 0)
  assert.ok(cited.length * 2 >= application.docs.coverLetter.paragraphs.length, "at least half the cover letter paragraphs cite evidence")
  const source = JSON.stringify(kb.profile)
  const tailored = [application.docs.resume.summary, ...application.docs.resume.experience.flatMap((e) => e.bullets.map((b) => b.text))]
  const numbers = tailored.join(" ").match(/\d[\d,.]*\d|\d/g) ?? []
  for (const n of numbers) assert.ok(source.includes(n), `number ${n} in the tailored resume appears in the source resume`)
  const prose = [...tailored, ...application.docs.coverLetter.paragraphs.map((p) => p.text)]
  for (const text of prose) assert.ok(!/\[[\w-]+(,\s*[\w-]+)*\]/.test(text), `no citation tags in prose: ${text.slice(0, 80)}`)
  assert.ok(!application.docs.coverLetter.closing.includes(kb.profile.name), "sign-off does not repeat the name")
  assert.ok(application.docs.resume.skills.length >= 6, "resume keeps a useful skills list")
  assert.ok(Array.isArray(application.claimCheck?.unsupported), "the letter went through the claim check")
  pass(
    "claim check",
    `${application.claimCheck.unsupported.length} unsupported after revision${application.claimCheck.revisedFrom ? ` (first draft had ${application.claimCheck.revisedFrom})` : ""}, by ${application.claimCheck.model}`
  )
  pass("grounding", `${application.docs.resume.skills.length} skills, unseen roles untouched, ${cited.length} of ${application.docs.coverLetter.paragraphs.length} paragraphs cited`)

  const patched = await fetch(`${base}/api/applications/${applicationId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status: "applied" }),
  })
  assert.ok(patched.ok, "status change accepted")
  const { rows: historyFacts } = await db.query("select title, text from chunks where kind = 'history' and source = 'system'")
  assert.ok(historyFacts.some((f) => f.title.includes(application.job.company)), "marking it applied wrote a history fact")
  pass("history fact", historyFacts.map((f) => f.title).join("; "))

  await mkdir(new URL("../docs/samples/", import.meta.url), { recursive: true })
  for (const doc of ["resume.pdf", "cover-letter.pdf"]) {
    const res = await fetch(`${base}/api/applications/${applicationId}/${doc}`)
    const bytes = Buffer.from(await res.arrayBuffer())
    assert.equal(res.headers.get("content-type"), "application/pdf")
    assert.equal(bytes.subarray(0, 5).toString(), "%PDF-", `${doc} is a PDF`)
    assert.ok(bytes.length > 2000, `${doc} has content`)
    await writeFile(new URL(`../docs/samples/sample-${doc}`, import.meta.url), bytes)
    pass(doc, `${bytes.length} bytes, saved to docs/samples/sample-${doc}`)
  }
} finally {
  for (const [table, columns] of Object.entries(tables)) {
    const list = columns === "*" ? "" : `(${columns})`
    // Cascade, since task_events references tasks; it is restored after them.
    await db.query(`truncate public.${table} cascade`)
    await db.query(`insert into public.${table} ${list} select * from verify_backup.${table}`)
    await db.query(`drop table verify_backup.${table}`)
  }
  await db.end()
  report.finishedAt = new Date().toISOString()
  await mkdir(new URL("../.audit/", import.meta.url), { recursive: true })
  await writeFile(new URL("../.audit/verify-report.json", import.meta.url), JSON.stringify(report, null, 2))
}
console.log(`\nAll ${report.checks.length} checks passed. Every table was restored.`)
