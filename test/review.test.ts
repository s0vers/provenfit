import { MockLanguageModelV4 } from "ai/test"
import { beforeEach, expect, test, vi } from "vitest"

import * as provider from "@/lib/ai/provider"
import { query } from "@/lib/db/client"
import * as http from "@/lib/jobs/http"
import { ingest } from "@/lib/knowledge/ingest"
import type { Fact } from "@/lib/knowledge/retrieve"
import { runSkill } from "@/lib/skills"
import { reviewPosting } from "@/lib/skills/review-job"
import { findReview } from "@/lib/jobs/review"
import * as fromUse from "@/lib/learning/from-use"
import { decideLearning, listLearnings, proposeLearning } from "@/lib/learning/learnings"
import { markNotProof, notProofReason } from "@/lib/learning/proof"
import { answerQuestion, openQuestions } from "@/lib/learning/questions"

vi.mock("@/lib/knowledge/embed", () => {
  const dimensions = 768
  const position = (word: string) =>
    [...word].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) % dimensions, 7)
  const embed = async (texts: string[]) =>
    texts.map((text) => {
      const vector = new Array<number>(dimensions).fill(0)
      for (const word of text.toLowerCase().match(/[a-z0-9]+/g) ?? []) vector[position(word)] += 1
      const length = Math.hypot(...vector) || 1
      return vector.map((value) => value / length)
    })
  return { dimensions, embed }
})

const says = (value: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(value) }],
  finishReason: { unified: "stop" as const, raw: undefined },
  usage: {
    inputTokens: { total: 100, noCache: 100, cacheRead: 0, cacheWrite: 0 },
    outputTokens: { total: 50, text: 50, reasoning: 0 },
  },
  warnings: [],
})

const requirements = {
  requirements: [
    { text: "GraphQL", must: true },
    { text: "Mentoring engineers", must: true },
    { text: "Kubernetes", must: false },
  ],
}

function answerWith(verdicts: unknown) {
  const model = new MockLanguageModelV4({ doGenerate: [says(requirements), says(verdicts)] })
  vi.spyOn(provider, "modelFor").mockResolvedValue({ model, id: "claude-opus-5-5" })
  return model
}

const context = { unattended: false }
let jobId: string

beforeEach(async () => {
  vi.restoreAllMocks()
  await query(
    "truncate searches, jobs, documents, model_calls, retrievals, retrieval_cases cascade",
  )
  await ingest({
    collection: "resume",
    origin: "upload",
    name: "resume.pdf",
    content: "resume",
    facts: ["Built GraphQL data layers at Ledgerly", "Mentored three engineers at Ledgerly"],
  })
  vi.spyOn(http, "getJson").mockImplementation(async (url: string) => {
    if (!url.startsWith("https://remotive.com")) throw new Error("HTTP 503")
    return {
      jobs: [
        {
          id: 7,
          url: "https://remotive.com/jobs/7",
          title: "Frontend Engineer",
          company_name: "Quillstack",
          publication_date: "2026-11-01T09:00:00",
          candidate_required_location: "Worldwide",
          description: "You need GraphQL and to mentor engineers. Kubernetes is a plus.",
        },
      ],
    } as never
  })
  await runSkill("find_jobs", { search: "Frontend", titles: ["Frontend Engineer"] }, context)
  ;[{ id: jobId }] = await query<{ id: string }>("select id from jobs")
})

test("a review proves each requirement with the fact and document behind it", async () => {
  const model = answerWith({
    summary: "Two of three requirements are proven.",
    verdicts: [
      { requirement: 1, status: "proven", evidence: ["F1"], reason: "Built GraphQL data layers." },
      { requirement: 2, status: "proven", evidence: ["F2"], reason: "Mentored three engineers." },
      { requirement: 3, status: "open", evidence: [], reason: "No fact mentions Kubernetes." },
    ],
  })

  const result = await runSkill("review_job", { jobId }, context)

  if (result.kind !== "review_job") throw new Error("wrong kind")
  expect(result).toMatchObject({ title: "Frontend Engineer", company: "Quillstack" })
  expect(result.requirements.map((one) => [one.text, one.must, one.status])).toEqual([
    ["GraphQL", true, "proven"],
    ["Mentoring engineers", true, "proven"],
    ["Kubernetes", false, "open"],
  ])
  expect(result.requirements[0].evidence).toMatchObject([
    { text: "Built GraphQL data layers at Ledgerly", source: { name: "resume.pdf" } },
  ])
  expect(result.requirements[2].evidence).toEqual([])
  const judged = JSON.stringify(model.doGenerateCalls[1].prompt)
  expect(judged).toContain("F1: Built GraphQL data layers at Ledgerly")
  expect(judged).toContain("Requirement 1 (required): GraphQL\\nOffered: F1, F2")

  const picked = await runSkill("pick_jobs", { search: "Frontend" }, context)
  expect(picked.kind === "pick_jobs" && picked.matches[0].proof).toEqual([
    "proven",
    "proven",
    "open",
  ])
  const calls = await query("select name, tier from model_calls order by created_at")
  expect(calls).toEqual([
    { name: "read-requirements", tier: "fast" },
    { name: "review-job", tier: "smart" },
  ])
})

test("a review records each requirement's retrieval with the facts it cited as used", async () => {
  answerWith({
    summary: "Two of three requirements are proven.",
    verdicts: [
      { requirement: 1, status: "proven", evidence: ["F1"], reason: "Built GraphQL data layers." },
      { requirement: 2, status: "proven", evidence: ["F2"], reason: "Mentored three engineers." },
      { requirement: 3, status: "open", evidence: [], reason: "No fact mentions Kubernetes." },
    ],
  })

  await runSkill("review_job", { jobId }, context)

  const facts = new Map(
    (await query<{ id: string; text: string }>("select id, text from chunks")).map((one) => [
      one.id,
      one.text,
    ]),
  )
  const rows = await query<{
    site: string
    text: string
    sent: number
    used: string[]
    job: string
  }>(`select site, text, sent, used::text[] as used, job_id as job from retrievals order by text`)
  expect(
    rows.map(({ site, text, sent, used, job }) => ({
      site,
      text,
      sent,
      used: used.map((id) => facts.get(id)),
      job: job === jobId,
    })),
  ).toEqual([
    {
      site: "requirement",
      text: "GraphQL",
      sent: 2,
      used: ["Built GraphQL data layers at Ledgerly"],
      job: true,
    },
    { site: "requirement", text: "Kubernetes", sent: 2, used: [], job: true },
    {
      site: "requirement",
      text: "Mentoring engineers",
      sent: 2,
      used: ["Mentored three engineers at Ledgerly"],
      job: true,
    },
  ])
})

test("a requirement is never proven by a fact that was not offered, or by none", async () => {
  answerWith({
    summary: "Everything is proven.",
    verdicts: [
      { requirement: 1, status: "proven", evidence: ["F3"], reason: "Sure." },
      { requirement: 2, status: "proven", evidence: ["F99"], reason: "Sure." },
      { requirement: 3, status: "proven", evidence: [], reason: "Sure." },
    ],
  })
  const result = await runSkill("review_job", { jobId }, context)
  if (result.kind !== "review_job") throw new Error("wrong kind")
  expect(result.requirements.map((one) => one.status)).toEqual(["open", "open", "open"])
  expect(result.requirements.every((one) => one.evidence.length === 0)).toBe(true)
})

test("a requirement the model skipped stays open", async () => {
  answerWith({
    summary: "Partly checked.",
    verdicts: [{ requirement: 1, status: "missing", evidence: [], reason: "States no GraphQL." }],
  })
  const result = await runSkill("review_job", { jobId }, context)
  if (result.kind !== "review_job") throw new Error("wrong kind")
  expect(result.requirements.map((one) => one.status)).toEqual(["missing", "open", "open"])
})

test("a posting that is not stored is refused", async () => {
  await expect(
    runSkill("review_job", { jobId: "00000000-0000-4000-8000-000000000000" }, context),
  ).rejects.toThrow("That posting is not stored.")
})

test("a posting already reviewed is shown again without a model, until the facts change or the user asks", async () => {
  const verdicts = {
    summary: "One proven.",
    verdicts: [{ requirement: 1, status: "proven", evidence: ["F1"], reason: "Built GraphQL." }],
  }
  const model = answerWith(verdicts)
  const first = await runSkill("review_job", { jobId }, context)

  const shown = await runSkill("review_job", { jobId }, context)
  expect(shown).toEqual(first)
  expect(model.doGenerateCalls).toHaveLength(2)

  const asked = answerWith(verdicts)
  await runSkill("review_job", { jobId, again: true }, context)
  expect(asked.doGenerateCalls).toHaveLength(2)

  await query("update jobs set review_stale = true")
  const stale = answerWith(verdicts)
  await runSkill("review_job", { jobId }, context)
  expect(stale.doGenerateCalls).toHaveLength(2)
})

test("a requirement that names what the posting does not is not reviewed", async () => {
  const model = new MockLanguageModelV4({
    doGenerate: [
      says({
        requirements: [
          { text: "GraphQL", must: true },
          { text: "Five years of Rust", must: true },
        ],
      }),
      says({ summary: "Checked.", verdicts: [] }),
    ],
  })
  vi.spyOn(provider, "modelFor").mockResolvedValue({ model, id: "claude-opus-5-5" })

  const result = await runSkill("review_job", { jobId }, context)

  expect(result.kind === "review_job" && result.requirements.map((one) => one.text)).toEqual([
    "GraphQL",
  ])
})

test("a job found by two searches is reviewed once, and both searches show that review", async () => {
  await runSkill("find_jobs", { search: "React", titles: ["Frontend Engineer"] }, context)
  expect(await query("select count(*)::int as jobs from jobs")).toEqual([{ jobs: 1 }])
  const model = answerWith({
    summary: "One proven.",
    verdicts: [{ requirement: 1, status: "proven", evidence: ["F1"], reason: "Built GraphQL." }],
  })

  const first = await runSkill("review_job", { jobId }, context)
  const second = await runSkill("review_job", { jobId }, context)

  expect(model.doGenerateCalls).toHaveLength(2)
  expect(second).toMatchObject({ summary: first.kind === "review_job" ? first.summary : "" })
  for (const search of ["Frontend", "React"]) {
    const picked = await runSkill("pick_jobs", { search }, context)
    expect(picked.kind === "pick_jobs" && picked.matches[0].proof).toEqual([
      "proven",
      "open",
      "open",
    ])
  }
})

test("a fact offered for two requirements is sent once, and proves only the requirements it was offered for", async () => {
  const model = answerWith({
    summary: "Two proven.",
    verdicts: [
      { requirement: 1, status: "proven", evidence: ["F1", "F2"], reason: "Built it." },
      { requirement: 2, status: "proven", evidence: ["F1", "F2"], reason: "Mentored." },
    ],
  })
  const fact = (id: string, text: string): Fact => ({
    id,
    text,
    collection: "resume",
    source: { name: "resume.pdf", origin: "upload" },
    entryId: null,
    score: 1,
  })
  const shared = fact("a", "Built GraphQL data layers at Ledgerly")
  const mentored = fact("b", "Mentored three engineers at Ledgerly")
  const review = await reviewPosting(
    {
      title: "Frontend Engineer",
      company: "Quillstack",
      description: "GraphQL, mentoring engineers, and Kubernetes as a plus",
    },
    async (text) => (text === "GraphQL" ? [shared] : [mentored, shared]),
    context,
  )

  const judged = JSON.stringify(model.doGenerateCalls[1].prompt)
  expect(judged.split("Built GraphQL data layers at Ledgerly")).toHaveLength(2)
  expect(judged).toContain("Mentoring engineers\\nOffered: F2, F1")
  expect(review.requirements.map((one) => one.evidence.map(({ factId }) => factId))).toEqual([
    ["a"],
    ["b", "a"],
    [],
  ])
})

test("a fact marked not proof leaves the requirement open, keeps a case, and a yes fills the case", async () => {
  answerWith({
    summary: "Two of three requirements are proven.",
    verdicts: [
      { requirement: 1, status: "proven", evidence: ["F1"], reason: "Built GraphQL data layers." },
      { requirement: 2, status: "proven", evidence: ["F2"], reason: "Mentored three engineers." },
      { requirement: 3, status: "open", evidence: [], reason: "No fact mentions Kubernetes." },
    ],
  })
  const reviewed = await runSkill("review_job", { jobId }, context)
  if (reviewed.kind !== "review_job") throw new Error("wrong kind")
  const wrong = reviewed.requirements[0].evidence[0].factId
  await query("truncate questions, learnings")
  await proposeLearning(
    {
      kind: "retrieval",
      statement: "Offer the data layers for GraphQL",
      direction: "prefer",
      terms: ["graphql"],
      factIds: [wrong],
    },
    null,
  )
  const [{ id: learning }] = await listLearnings()
  await decideLearning(learning, true)

  expect(await markNotProof(jobId, "GraphQL", wrong)).toBe(true)
  expect(await markNotProof(jobId, "GraphQL", wrong)).toBe(false)

  const review = await findReview(jobId)
  expect(review?.requirements[0]).toMatchObject({
    text: "GraphQL",
    status: "open",
    reason: notProofReason,
    evidence: [],
  })
  expect(review?.requirements[1].status).toBe("proven")
  const [kept] = await query<{ site: string; text: string; wrong: string[]; needed: string[] }>(
    "select site, text, wrong::text[] as wrong, needed::text[] as needed from retrieval_cases",
  )
  expect(kept).toEqual({ site: "requirement", text: "GraphQL", wrong: [wrong], needed: [] })
  expect((await listLearnings())[0].enabled).toBe(false)

  const question = (await openQuestions(5)).find((one) => one.requirement === "GraphQL")
  expect(question).toBeDefined()
  await answerQuestion(question!.id, true)
  const [filled] = await query<{ needed: string[]; text: string }>(
    `select needed::text[] as needed, (select text from chunks where id = needed[1]) as text
     from retrieval_cases`,
  )
  expect(filled).toEqual({ needed: [expect.any(String)], text: "Has worked with GraphQL" })
})

test("a review does not wait on learning from use", async () => {
  answerWith({
    summary: "One of three requirements is proven.",
    verdicts: [
      { requirement: 1, status: "proven", evidence: ["F1"], reason: "Built GraphQL data layers." },
      { requirement: 2, status: "open", evidence: [], reason: "No fact." },
      { requirement: 3, status: "open", evidence: [], reason: "No fact." },
    ],
  })
  const learn = vi.spyOn(fromUse, "learnSoon")
  await runSkill("review_job", { jobId }, context)
  expect(learn).not.toHaveBeenCalled()
})

test("two facts marked not proof at once both leave the evidence", async () => {
  answerWith({
    summary: "Proven.",
    verdicts: [
      { requirement: 1, status: "proven", evidence: ["F1", "F2"], reason: "Both." },
      { requirement: 2, status: "open", evidence: [], reason: "No fact." },
      { requirement: 3, status: "open", evidence: [], reason: "No fact." },
    ],
  })
  const reviewed = await runSkill("review_job", { jobId }, context)
  if (reviewed.kind !== "review_job") throw new Error("wrong kind")
  const cited = reviewed.requirements[0].evidence.map((one) => one.factId)
  expect(cited).toHaveLength(2)

  expect(await Promise.all(cited.map((fact) => markNotProof(jobId, "GraphQL", fact)))).toEqual([
    true,
    true,
  ])

  expect((await findReview(jobId))?.requirements[0]).toMatchObject({ status: "open", evidence: [] })
  expect(await query("select 1 from retrieval_cases")).toHaveLength(2)
})

test("a fact marked not proof for a requirement is not offered for it in a later review", async () => {
  const verdicts = {
    summary: "Proven.",
    verdicts: [
      { requirement: 1, status: "proven", evidence: ["F1"], reason: "Built it." },
      { requirement: 2, status: "open", evidence: [], reason: "No fact." },
      { requirement: 3, status: "open", evidence: [], reason: "No fact." },
    ],
  }
  const model = new MockLanguageModelV4({
    doGenerate: [says(requirements), says(verdicts), says(requirements), says(verdicts)],
  })
  vi.spyOn(provider, "modelFor").mockResolvedValue({ model, id: "claude-opus-5-5" })
  const first = await runSkill("review_job", { jobId }, context)
  if (first.kind !== "review_job") throw new Error("wrong kind")
  const wrong = first.requirements[0].evidence[0]
  await markNotProof(jobId, "GraphQL", wrong.factId)

  const again = await runSkill("review_job", { jobId, again: true }, context)

  if (again.kind !== "review_job") throw new Error("wrong kind")
  expect(again.requirements[0].evidence.map((one) => one.factId)).not.toContain(wrong.factId)
  const [latest] = await query<{ found: string[] }>(
    `select found::text[] as found from retrievals where text = 'GraphQL'
     order by created_at desc limit 1`,
  )
  expect(latest.found).not.toContain(wrong.factId)
})
