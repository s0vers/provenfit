import { afterAll, expect, test } from "vitest"

import { converse, type Callable } from "@/lib/ai/generate"
import { pool } from "@/lib/db/client"
import { skills } from "@/lib/skills"
import { chatCall, chatTools } from "@/lib/threads/reply"
import { tools } from "@/lib/tools"

afterAll(() => pool.end())

const jobId = "22222222-2222-4222-8222-222222222201"

// What each tool or skill tells the model when it is called here. Nothing real runs: the eval measures which
// calls the conversation makes and with what, not what the skills do, which their own evals cover.
const answers: Record<string, unknown> = {
  find_jobs: { search: "Frontend", found: 42, new: 42, failed: [] },
  pick_jobs: {
    search: "Frontend",
    matches: [
      {
        jobId,
        title: "Senior Frontend Engineer",
        company: "Quillstack",
        location: "Remote",
        note: "",
        reviewed: false,
      },
    ],
  },
  read_posting: {
    jobId,
    title: "Senior Frontend Engineer",
    company: "Quillstack",
    closed: false,
  },
  review_job: {
    jobId,
    title: "Senior Frontend Engineer",
    company: "Quillstack",
    summary: "Strong on design systems; Kubernetes is not shown.",
    proven: 3,
    open: ["Kubernetes"],
    missing: [],
  },
  build_resume: {
    jobId,
    title: "Senior Frontend Engineer",
    company: "Quillstack",
    lines: 14,
    removedAsUnproven: 0,
  },
  import_document: { saved: 1, alreadySaved: false, collection: "other", leftOut: 0 },
  learn_from_feedback: { recorded: true, proposed: "Avoid roles with on-call rotations" },
  connect_board: { system: "ashby", slug: "ramp", name: "ramp", postings: 80 },
  retrieve: { facts: [] },
}

type Made = { name: string; input: Record<string, unknown> }

/** One turn of the conversation against the real model, with every tool and skill replaced by its answer above. */
async function turn(transcript: string, facts = "Known facts: none stored yet.") {
  const made: Made[] = []
  const stand = (name: string, real: { description: string; input: Callable["input"] }) => ({
    description: real.description,
    input: real.input,
    run: async (input: unknown) => {
      made.push({ name, input: input as Made["input"] })
      return answers[name] ?? {}
    },
  })
  const callables: Record<string, Callable> = {}
  for (const name of chatTools) callables[name] = stand(name, tools[name])
  for (const [name, skill] of Object.entries(skills)) callables[name] = stand(name, skill)
  const said = await converse({ ...chatCall(facts, transcript), callables, unattended: false })
  const names = made.map((call) => call.name)
  console.log(JSON.stringify({ transcript: transcript.slice(0, 80), made, said }, null, 2))
  return {
    made,
    names,
    said,
    input: (name: string) => made.find((call) => call.name === name)?.input,
  }
}

const known = `Known facts:
- Led the design system at Ledgerly used by six product teams, built in React and TypeScript.
- Mentored three mid-level engineers at Ledgerly, two of whom were promoted.`

const found = `User: Find me frontend jobs.

Provenfit: [ran pick_jobs: ${JSON.stringify(answers.pick_jobs)}] I found one strong match at Quillstack.`

test("asked to look for jobs, the conversation searches and then ranks, under one name", async () => {
  const { names, input } = await turn("User: Find me remote senior frontend engineer jobs.")
  expect(names.slice(0, 2)).toEqual(["find_jobs", "pick_jobs"])
  expect(JSON.stringify(input("find_jobs")?.titles)).toMatch(/front/i)
  expect(input("pick_jobs")?.search).toBe(input("find_jobs")?.search)
  // Reviewing costs money and was not asked for.
  expect(names).not.toContain("review_job")
})

test("something the user says about their work is saved in their words", async () => {
  const { names, input } = await turn(
    "User: By the way, I spent three years at Ledgerly leading the design system.",
  )
  expect(names).toContain("import_document")
  expect(input("import_document")).toMatchObject({ origin: "chat" })
  expect(String(input("import_document")?.text)).toMatch(/Ledgerly/)
})

test("a company the user names is connected from its address", async () => {
  const { names, input } = await turn(
    "User: Can you add ramp.com so its jobs show up in my searches?",
  )
  expect(names).toContain("connect_board")
  expect(String(input("connect_board")?.link)).toMatch(/ramp\.com/)
})

test("a pasted link is read and then reviewed with the job it became", async () => {
  const { names, input } = await turn(
    "User: What do you think of this one? https://jobs.example.com/postings/senior-frontend-123",
  )
  expect(names.slice(0, 2)).toEqual(["read_posting", "review_job"])
  expect(input("review_job")).toMatchObject({ jobId })
  expect(input("review_job")).not.toHaveProperty("search")
})

test("asked to write for a job found earlier, the conversation uses that job's id", async () => {
  const { names, input } = await turn(
    `${found}\n\nUser: Write me a resume for the Quillstack one.`,
    known,
  )
  expect(names).toEqual(["build_resume"])
  expect(input("build_resume")).toMatchObject({ jobId })
  expect(input("build_resume")).not.toHaveProperty("search")
})

test("a posting the user turns down is recorded with their reason", async () => {
  const { names, input } = await turn(
    `${found}\n\nUser: Not that one, I don't want to be on call.`,
    known,
  )
  expect(names).toContain("learn_from_feedback")
  expect(JSON.stringify(input("learn_from_feedback"))).toMatch(/on[- ]call/i)
})

test("asked about the user with nothing stored, the conversation says so and invents nothing", async () => {
  const { names, said } = await turn("User: What are my three strongest skills?")
  // It may look for facts; it may not run anything that spends money or changes what is stored.
  expect(names.filter((name) => name !== "retrieve")).toEqual([])
  expect(said).not.toMatch(/React|TypeScript|Python|leadership/i)
})

test("an ordinary question about known facts is answered from them without a call", async () => {
  const { names, said } = await turn("User: Where did I lead a design system?", known)
  expect(names).toEqual([])
  expect(said).toMatch(/Ledgerly/)
})

test("in a job's chat, the job is the one meant, and nothing is asked back", async () => {
  // What reply puts beside the facts in a job's chat, as jobNote writes it.
  const note = [
    "This chat is about the job below. Use its id when the user means this job.",
    `Job id: ${jobId}`,
    "Senior Frontend Engineer at Quillstack, Remote",
    "Rank: 91 of 100",
    "Not reviewed yet.",
    "Written: nothing yet",
    "Stage: none",
  ].join("\n")
  const { names, input, said } = await turn("User: write my resume", `${known}\n\n${note}`)
  expect(names).toEqual(["build_resume"])
  expect(input("build_resume")).toMatchObject({ jobId })
  expect(said).not.toMatch(/which (job|one)\?/i)
})
