import { MockLanguageModelV4 } from "ai/test"
import { beforeEach, expect, test, vi } from "vitest"

import * as provider from "@/lib/ai/provider"
import { query } from "@/lib/db/client"
import * as http from "@/lib/jobs/http"
import { rankAround, rankJobs } from "@/lib/jobs/matches"
import { ingest } from "@/lib/knowledge/ingest"
import { keptRate, withdrawRejection } from "@/lib/learning/feedback"
import {
  activeLearnings,
  decideLearning,
  deleteLearning,
  editLearning,
  listLearnings,
  setLearningEnabled,
} from "@/lib/learning/learnings"
import {
  afterFactRetired,
  answerQuestion,
  openQuestions,
  refreshQuestions,
} from "@/lib/learning/questions"
import { runSkill } from "@/lib/skills"

// One position per word, so postings that share words are alike.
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
function answerWith(...values: unknown[]) {
  const model = new MockLanguageModelV4({ doGenerate: values.map(says) })
  vi.spyOn(provider, "modelFor").mockResolvedValue({ model, id: "claude-haiku-5-5" })
  return model
}

const job = (id: number, company: string, description: string) => ({
  id,
  url: `https://remotive.com/jobs/${id}`,
  title: "Frontend Engineer",
  company_name: company,
  publication_date: "2026-11-01T09:00:00",
  candidate_required_location: "Worldwide",
  description,
})
const team = "Build React interfaces for our design system team."

const context = { unattended: false }
const ids: Record<string, string> = {}
const picked = async () => {
  const result = await runSkill("pick_jobs", { search: "Frontend" }, context)
  if (result.kind !== "pick_jobs") throw new Error("wrong kind")
  return result.matches
}
const reject = (company: string, reason?: string) =>
  runSkill("learn_from_feedback", { jobId: ids[company], reason }, context)

beforeEach(async () => {
  vi.restoreAllMocks()
  await query(
    "truncate searches, jobs, documents, feedback, learnings, questions, model_calls cascade",
  )
  await ingest({
    collection: "resume",
    origin: "upload",
    name: "resume.pdf",
    content: "resume",
    facts: ["Builds React interfaces and design systems"],
  })
  vi.spyOn(http, "getJson").mockImplementation(async (url: string) => {
    if (!url.startsWith("https://remotive.com")) throw new Error("HTTP 503")
    return {
      jobs: [
        job(1, "Quillstack", `${team} On-call rotation every third week.`),
        job(2, "Lumen", `${team} Rotation every third week.`),
        job(3, "Ottervale", "Maintain PHP templates for a WordPress storefront."),
      ],
    } as never
  })
  await runSkill("find_jobs", { search: "Frontend", titles: ["Frontend Engineer"] }, context)
  for (const row of await query<{ id: string; company: string }>("select id, company from jobs"))
    ids[row.company] = row.id
})

test("a rejected posting leaves the list, and one much like it at another company ranks lower and says why", async () => {
  const before = await picked()
  const model = answerWith()

  const result = await reject("Quillstack")

  expect(result).toMatchObject({ kind: "learn_from_feedback", reason: null, proposed: null })
  // No reason was given, so no model was asked.
  expect(model.doGenerateCalls).toHaveLength(0)
  const after = await picked()
  expect(after.map((match) => match.company).sort()).toEqual(["Lumen", "Ottervale"])
  const lumen = (list: typeof after) => list.find((match) => match.company === "Lumen")!
  expect(lumen(after).rank).toBeLessThan(lumen(before).rank)
  expect(lumen(after).note).toBe(
    "Much like Frontend Engineer at Quillstack, which you said was not a fit",
  )
  expect(after.find((match) => match.company === "Ottervale")!.note).toBeNull()
})

test("a reason becomes a proposed learning that changes nothing until the user approves it", async () => {
  const before = (await picked()).find((match) => match.company === "Quillstack")!
  answerWith({
    learn: true,
    statement: "Avoid on-call roles",
    direction: "avoid",
    terms: ["On-Call", "on-call", "pager duty"],
  })

  const result = await reject("Ottervale", "They said there is an on-call rotation")

  if (result.kind !== "learn_from_feedback" || !result.proposed) throw new Error("no proposal")
  expect(result.proposed).toMatchObject({
    statement: "Avoid on-call roles",
    terms: ["on-call", "pager duty"],
  })
  const quillstack = async () => (await picked()).find((match) => match.company === "Quillstack")!
  // Proposed is not approved: the posting that mentions on-call is exactly where it was.
  expect(await activeLearnings()).toEqual([])
  expect(await quillstack()).toMatchObject({ rank: before.rank, note: null })

  await decideLearning(result.proposed.id, true)
  await rankJobs()
  expect((await quillstack()).rank).toBeCloseTo(before.rank * 0.6, 5)
  expect((await quillstack()).note).toBe('Mentions "on-call": Avoid on-call roles')
  const [stored] = await listLearnings()
  expect(stored).toMatchObject({
    state: "approved",
    enabled: true,
    reason: "They said there is an on-call rotation",
  })

  // Switched off, edited to words the posting does not use, or deleted: each takes the effect away.
  await setLearningEnabled(stored.id, false)
  await rankJobs()
  expect((await quillstack()).note).toBeNull()
  await setLearningEnabled(stored.id, true)
  await editLearning(stored.id, "Avoid night shifts", ["night shift"])
  await rankJobs()
  expect((await quillstack()).note).toBeNull()
  await deleteLearning(stored.id)
  expect(await listLearnings()).toEqual([])
})

test("a declined learning, and a reason about one company only, change nothing", async () => {
  answerWith({ learn: true, statement: "Avoid React", direction: "avoid", terms: ["react"] })
  const first = await reject("Ottervale", "Too much React")
  if (first.kind !== "learn_from_feedback" || !first.proposed) throw new Error("no proposal")
  await decideLearning(first.proposed.id, false)
  await rankJobs()
  expect((await picked()).every((match) => match.note === null)).toBe(true)
  // A decision is final here; it cannot be flipped by deciding again.
  await decideLearning(first.proposed.id, true)
  expect(await activeLearnings()).toEqual([])

  answerWith({ learn: false, statement: "", direction: "avoid", terms: [] })
  const second = await reject("Lumen", "The recruiter was rude")
  expect(second).toMatchObject({ proposed: null, reason: "The recruiter was rude" })
  expect((await listLearnings()).map((learning) => learning.state)).toEqual(["declined"])
})

const requirements = {
  requirements: [
    { text: "React", must: true },
    { text: "Kubernetes", must: true },
  ],
}
const verdicts = (kubernetes: "open" | "proven") => ({
  summary: "Checked.",
  verdicts: [
    { requirement: 1, status: "proven", evidence: ["F1"], reason: "Builds React interfaces." },
    {
      requirement: 2,
      status: kubernetes,
      evidence: kubernetes === "proven" ? ["F5", "F6"] : [],
      reason: "Kubernetes.",
    },
  ],
})

test("an open requirement becomes a question, a yes becomes a fact, and the review goes out of date", async () => {
  answerWith(requirements, verdicts("open"))
  await runSkill("review_job", { jobId: ids.Quillstack }, context)

  const [question] = await openQuestions(3)
  expect(question).toMatchObject({ requirement: "Kubernetes", askedBy: 1 })
  expect(await keptRate()).toBe(1)

  await answerQuestion(question.id, true)

  const facts = await query(
    "select c.text, c.collection, d.origin from chunks c join documents d on d.id = c.document_id where d.origin = 'question'",
  )
  expect(facts).toEqual([
    {
      text: "Has Kubernetes, as the user confirmed when asked.",
      collection: "other",
      origin: "question",
    },
  ])
  const [{ stale }] = await query<{ stale: boolean }>(
    "select review_stale as stale from jobs where review is not null",
  )
  expect(stale).toBe(true)
  // An answered question is not asked again, even though the old review still lists it as open.
  await refreshQuestions()
  expect(await openQuestions(3)).toEqual([])

  // Running the review again, with the new fact offered, proves it and clears the mark.
  answerWith(requirements, verdicts("proven"))
  const again = await runSkill("reevaluate", { reviews: 1 }, context)
  expect(again).toMatchObject({ kind: "reevaluate", searches: 1, stale: 0 })
  expect(again.kind === "reevaluate" && again.reviewed).toEqual([
    { title: "Frontend Engineer", company: "Quillstack", proof: ["proven", "proven"] },
  ])
})

test("a no is remembered without becoming a fact, and the kept rate counts rejections of reviewed postings", async () => {
  answerWith(requirements, verdicts("open"), requirements, verdicts("open"))
  await runSkill("review_job", { jobId: ids.Quillstack }, context)
  await runSkill("review_job", { jobId: ids.Lumen }, context)
  const gaps = await runSkill("ask_gaps", {}, context)
  expect(gaps.kind === "ask_gaps" && gaps.questions).toMatchObject([
    { requirement: "Kubernetes", askedBy: 2 },
  ])

  await answerQuestion((await openQuestions(1))[0].id, false)
  expect(await openQuestions(3)).toEqual([])
  const [{ count }] = await query<{ count: string }>(
    "select count(*) from documents where origin = 'question'",
  )
  expect(count).toBe("0")

  await reject("Lumen")
  expect(await keptRate()).toBe(0.5)
  // With nothing asked to be reviewed again, re-evaluating only ranks, which costs nothing.
  const model = answerWith()
  expect(await runSkill("reevaluate", {}, context)).toMatchObject({ reviewed: [] })
  expect(model.doGenerateCalls).toHaveLength(0)
})

test("retiring a fact marks the reviews that cite it as out of date, and no others", async () => {
  answerWith(requirements, verdicts("proven"), requirements, verdicts("proven"))
  await runSkill("review_job", { jobId: ids.Quillstack }, context)
  await runSkill("review_job", { jobId: ids.Lumen }, context)
  const [{ id: cited }] = await query<{ id: string }>("select id from chunks")
  const stale = () =>
    query<{ stale: boolean }>(
      "select review_stale as stale from jobs where review is not null order by stale",
    )

  await afterFactRetired("00000000-0000-4000-8000-000000000000")
  expect((await stale()).map((row) => row.stale)).toEqual([false, false])

  await afterFactRetired(cited)
  expect((await stale()).map((row) => row.stale)).toEqual([true, true])
})

test("Not a fit said in one search holds in every search, and in the daily run", async () => {
  await runSkill("find_jobs", { search: "React", titles: ["Frontend Engineer"] }, context)
  await reject("Quillstack")

  const inReact = await runSkill("pick_jobs", { search: "React" }, context)
  expect(
    inReact.kind === "pick_jobs" && inReact.matches.map((match) => match.company).sort(),
  ).toEqual(["Lumen", "Ottervale"])
  // The daily run reviews the best of each search, leaving out what the user turned down.
  await query("insert into settings (key, value) values ('dailyBudgetUsd', '5')")
  const reviewed: string[] = []
  vi.spyOn(provider, "modelFor").mockImplementation(async () => {
    throw new Error("no model in this test")
  })
  const review = await import("@/lib/skills/review-job")
  vi.spyOn(review.reviewJob, "run").mockImplementation(async ({ jobId }) => {
    reviewed.push(Object.entries(ids).find(([, id]) => id === jobId)![0])
    return {
      kind: "review_job",
      jobId,
      title: "",
      company: "",
      location: "",
      url: "",
      summary: "",
      requirements: [],
    }
  })
  await runSkill("daily_search", {}, { unattended: true })
  expect(reviewed).not.toContain("Quillstack")
  expect(reviewed.length).toBeGreaterThan(0)
})

test("Not a fit reranks only the jobs it can move, and they end up as a full rerank leaves them", async () => {
  await reject("Quillstack")
  const after = await query("select id, rank, note from jobs order by id")
  await rankJobs()
  expect(await query("select id, rank, note from jobs order by id")).toEqual(after)

  await withdrawRejection(ids.Quillstack)
  await rankAround(ids.Quillstack)
  const back = await query("select id, rank, note from jobs order by id")
  await rankJobs()
  expect(await query("select id, rank, note from jobs order by id")).toEqual(back)
  expect(back.map((row) => row.note)).toEqual([null, null, null])
})
