import { MockLanguageModelV4 } from "ai/test"
import { beforeEach, expect, test, vi } from "vitest"

import * as provider from "@/lib/ai/provider"
import { listApplications, responseRate } from "@/lib/applications"
import { query } from "@/lib/db/client"
import { jobById } from "@/lib/jobs/job"
import { deleteSearch } from "@/lib/jobs/searches"
import * as http from "@/lib/jobs/http"
import { ingest } from "@/lib/knowledge/ingest"
import { runSkill } from "@/lib/skills"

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
  vi.spyOn(provider, "modelFor").mockResolvedValue({ model, id: "claude-opus-5-5" })
  return model
}

const context = { unattended: false }
const ids: Record<string, string> = {}
const track = (company: string, stage: string) =>
  runSkill("track_application", { jobId: ids[company], stage }, context)

beforeEach(async () => {
  vi.restoreAllMocks()
  await query("truncate searches, jobs, documents, model_calls cascade")
  await ingest({
    collection: "resume",
    origin: "upload",
    name: "resume.pdf",
    content: "resume",
    facts: ["Led the React design system at Ledgerly", "Mentored three engineers at Ledgerly"],
  })
  vi.spyOn(http, "getJson").mockImplementation(async (url: string) => {
    if (!url.startsWith("https://remotive.com")) throw new Error("HTTP 503")
    return {
      jobs: ["Quillstack", "Lumen", "Ottervale"].map((company, index) => ({
        id: index + 1,
        url: `https://remotive.com/jobs/${index + 1}`,
        title: "Frontend Engineer",
        company_name: company,
        publication_date: "2026-11-01T09:00:00",
        candidate_required_location: "Worldwide",
        description: "Own our React design system and mentor engineers. Kubernetes is a plus.",
      })),
    } as never
  })
  await runSkill("find_jobs", { search: "Frontend", titles: ["Frontend Engineer"] }, context)
  for (const row of await query<{ id: string; company: string }>("select id, company from jobs"))
    ids[row.company] = row.id
})

test("a job can be tracked without writing for it, and its stage moves forward and back", async () => {
  expect(await responseRate()).toBeNull()
  expect(await track("Quillstack", "applied")).toEqual({
    kind: "track_application",
    title: "Frontend Engineer",
    company: "Quillstack",
    stage: "applied",
  })
  await track("Quillstack", "interview")
  await track("Lumen", "applied")
  await track("Ottervale", "rejected")

  const applications = await listApplications()
  expect(applications.map((one) => [one.company, one.stage]).sort()).toEqual([
    ["Lumen", "applied"],
    ["Ottervale", "rejected"],
    ["Quillstack", "interview"],
  ])
  expect(applications[0]).toMatchObject({
    written: [],
    proof: null,
    hasPrep: false,
  })
  expect(await responseRate()).toEqual({ responded: 1, sent: 2 })

  await expect(track("Quillstack", "hired")).rejects.toThrow()
})

test("an application rejected after its interview was sent and had a response", async () => {
  await track("Quillstack", "applied")
  await track("Quillstack", "interview")
  await track("Quillstack", "rejected")
  await track("Lumen", "offer")
  await track("Ottervale", "rejected")

  expect(await responseRate()).toEqual({ responded: 2, sent: 2 })
})

test("every way a stage changes is recorded once, with its date", async () => {
  await track("Quillstack", "applied")
  await track("Quillstack", "applied")
  await track("Quillstack", "interview")
  answerWith(
    {
      summary: [{ text: "Led a design system.", facts: ["F1", "F2"] }],
      skills: [],
      entries: [],
    },
    { verdicts: [{ line: 1, verdict: "supported", reason: "Stated." }] },
  )
  await runSkill("build_resume", { jobId: ids.Lumen }, context)

  const rows = await query<{ company: string; stage: string; dated: boolean }>(
    `select j.company, c.stage, c.changed_at is not null as dated
     from stage_changes c join applications a on a.id = c.application_id join jobs j on j.id = a.job_id
     order by j.company, c.changed_at, c.stage`,
  )
  expect(rows).toEqual([
    { company: "Lumen", stage: "written", dated: true },
    { company: "Quillstack", stage: "applied", dated: true },
    { company: "Quillstack", stage: "interview", dated: true },
  ])
})

test("writing a document does not move an application back from a later stage", async () => {
  await track("Quillstack", "interview")
  answerWith(
    {
      summary: [{ text: "Led a design system.", facts: ["F1", "F2"] }],
      skills: [],
      entries: [],
    },
    { verdicts: [{ line: 1, verdict: "supported", reason: "Stated." }] },
  )
  await runSkill("build_resume", { jobId: ids.Quillstack }, context)

  const [application] = await listApplications()
  expect(application).toMatchObject({
    company: "Quillstack",
    stage: "interview",
    written: ["resume"],
  })
})

test("interview prep keeps points a fact proves, and leaves a question with nothing proven open", async () => {
  const model = answerWith(
    {
      questions: [
        {
          question: "Tell me about a design system you led.",
          about: "Design system ownership",
          points: [
            { text: "I led the React design system at Ledgerly.", facts: ["F1", "F2"] },
            { text: "It cut our release time in half.", facts: ["F1", "F2"] },
          ],
        },
        {
          question: "How have you run Kubernetes in production?",
          about: "Kubernetes",
          points: [{ text: "I ran clusters for three years.", facts: [] }],
        },
        { question: "What do you know about us?", about: "The company", points: [] },
      ],
    },
    {
      verdicts: [
        { line: 1, verdict: "supported", reason: "Stated." },
        { line: 2, verdict: "unsupported", reason: "No fact gives a release time." },
        { line: 3, verdict: "supported", reason: "Fine." },
      ],
    },
  )

  const result = await runSkill("interview_prep", { jobId: ids.Quillstack }, context)

  if (result.kind !== "interview_prep") throw new Error("wrong kind")
  expect(
    result.questions.map((one) => [one.question, one.points.map((point) => point.text)]),
  ).toEqual([
    ["Tell me about a design system you led.", ["I led the React design system at Ledgerly."]],
    ["How have you run Kubernetes in production?", []],
    ["What do you know about us?", []],
  ])
  expect(result.questions[0].points[0].evidence[0].source.name).toBe("resume.pdf")
  expect(model.doGenerateCalls).toHaveLength(2)
  const [application] = await listApplications()
  expect(application).toMatchObject({ company: "Quillstack", stage: "interview", hasPrep: true })
  const calls = await query("select name, tier from model_calls order by created_at")
  expect(calls).toEqual([
    { name: "interview-prep", tier: "smart" },
    { name: "check-claims", tier: "mid" },
  ])
})

test("a job found by two searches has one application", async () => {
  await runSkill("find_jobs", { search: "React", titles: ["Frontend Engineer"] }, context)
  await track("Quillstack", "applied")
  await track("Quillstack", "interview")

  const applications = await listApplications()
  expect(applications.map((one) => [one.company, one.stage])).toEqual([["Quillstack", "interview"]])
})

test("deleting a search keeps its jobs, with their reviews and applications", async () => {
  await track("Quillstack", "applied")
  await query('update jobs set review = \'{"summary":"s","requirements":[]}\' where id = $1', [
    ids.Quillstack,
  ])
  const [search] = await query<{ id: string }>("select id from searches")

  await deleteSearch(search.id)

  expect(await query("select count(*)::int as jobs from jobs")).toEqual([{ jobs: 3 }])
  expect(await query("select count(*)::int as matches from matches")).toEqual([{ matches: 0 }])
  expect((await jobById(ids.Quillstack))?.review?.summary).toBe("s")
  expect((await listApplications()).map((one) => [one.company, one.stage])).toEqual([
    ["Quillstack", "applied"],
  ])
})

test("an interview point that is true but answers another question is dropped, and its question kept", async () => {
  const model = new MockLanguageModelV4({
    doGenerate: async ({ prompt }) => {
      const text = JSON.stringify(prompt)
      if (!text.includes("Line 1:"))
        return says({
          questions: [
            {
              question: "How would you show advanced Spanish with clients?",
              about: "Spanish proficiency",
              points: [{ text: "I led the design system at Ledgerly.", facts: ["F1"] }],
            },
            {
              question: "Tell me about a design system you led.",
              about: "Design system ownership",
              points: [{ text: "I led the React design system at Ledgerly.", facts: ["F1"] }],
            },
          ],
        })
      const lines = text.split(/Line \d+:/).slice(1)
      return says({
        verdicts: lines.map((one: string, at: number) => ({
          line: at + 1,
          verdict: /answers: .*Spanish/.test(one) ? "unsupported" : "supported",
          reason: /answers: .*Spanish/.test(one) ? "It does not answer the question." : "Stated.",
        })),
      })
    },
  })
  vi.spyOn(provider, "modelFor").mockResolvedValue({ model, id: "claude-sonnet-5-5" })

  const result = await runSkill("interview_prep", { jobId: ids.Quillstack }, context)

  if (result.kind !== "interview_prep") throw new Error("wrong kind")
  expect(
    result.questions.map((one) => [one.question, one.points.map((point) => point.text)]),
  ).toEqual([
    ["How would you show advanced Spanish with clients?", []],
    ["Tell me about a design system you led.", ["I led the React design system at Ledgerly."]],
  ])
})
