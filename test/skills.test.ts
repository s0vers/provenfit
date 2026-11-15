import { readFileSync } from "node:fs"

import { simulateReadableStream } from "ai"
import { MockLanguageModelV4 } from "ai/test"
import { beforeEach, expect, test, vi } from "vitest"

import * as provider from "@/lib/ai/provider"
import { query } from "@/lib/db/client"
import { documentText, UnreadableDocument } from "@/lib/knowledge/document"
import { changeLinks, getSetting } from "@/lib/settings"
import { newLink } from "@/lib/settings/links"
import { estimate, runSkill, UnknownSkill } from "@/lib/skills"
import { ownLinks } from "@/lib/skills/import-document"
import { addMessage, newThread, messagesIn } from "@/lib/threads"
import { reply } from "@/lib/threads/reply"
import * as publicFetchModule from "@/lib/web/public-fetch"

vi.mock("@/lib/knowledge/embed", () => ({
  dimensions: 768,
  embed: async (texts: string[]) => texts.map(() => [1, ...new Array<number>(767).fill(0)]),
}))

const usage = {
  inputTokens: { total: 100, noCache: 100, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 50, text: 50, reasoning: 0 },
}
const says = (text: string) => ({
  content: [{ type: "text" as const, text }],
  finishReason: { unified: "stop" as const, raw: undefined },
  usage,
  warnings: [],
})
const calls = (toolName: string, input: unknown) => ({
  content: [
    { type: "tool-call" as const, toolCallId: "call-1", toolName, input: JSON.stringify(input) },
  ],
  finishReason: { unified: "tool-calls" as const, raw: undefined },
  usage,
  warnings: [],
})

/** An answer as the pieces a provider streams: a conversation reads its replies this way. */
const streamed = ({ content, finishReason }: ReturnType<typeof says | typeof calls>) => ({
  stream: simulateReadableStream<unknown>({
    chunks: [
      ...content.flatMap((part): unknown[] =>
        part.type === "text"
          ? [
              { type: "text-start" as const, id: "1" },
              { type: "text-delta" as const, id: "1", delta: part.text },
              { type: "text-end" as const, id: "1" },
            ]
          : [part],
      ),
      { type: "finish" as const, finishReason, usage },
    ],
  }) as never,
})

function answerWith(...answers: ReturnType<typeof says | typeof calls>[]) {
  const model = new MockLanguageModelV4({ doGenerate: answers })
  vi.spyOn(provider, "modelFor").mockResolvedValue({ model, id: "claude-sonnet-5-5" })
  return model
}

const resume = readFileSync("test/fixtures/resume.txt", "utf8")
const extracted = {
  collection: "resume",
  facts: [
    "Led the design system at Ledgerly used by six product teams, built in React and TypeScript.",
    "Mentored three mid-level engineers at Ledgerly, two of whom were promoted.",
  ],
  contact: { name: "Jordan Rivera", address: "Oakland, California" },
}

beforeEach(async () => {
  vi.restoreAllMocks()
  await query("truncate documents, entries, threads, settings, model_calls cascade")
})

test("importing a resume saves its facts and hides contact details from the model", async () => {
  const model = answerWith(says(JSON.stringify(extracted)))

  const result = await runSkill(
    "import_document",
    { name: "resume.txt", text: resume, origin: "upload" },
    { unattended: false },
  )

  expect(result).toEqual({
    kind: "import_document",
    name: "resume.txt",
    collection: "resume",
    facts: extracted.facts,
    entries: [],
    added: 2,
    duplicate: false,
    leftOut: [],
    known: [],
    gone: [],
    disagrees: [],
    // The resume names its own GitHub account, which the card offers to keep.
    links: ["https://github.com/jordanrivera"],
  })
  // The email, phone and link were found on this machine first, so the provider never saw them. The link is
  // hidden for this call only: a page names other people's links too, so none is saved as the user's own.
  const sent = JSON.stringify(model.doGenerateCalls[0].prompt)
  expect(sent).toContain("[EMAIL]")
  expect(sent).not.toContain("jordan.rivera@example.com")
  expect(sent).not.toContain("555-0134")
  expect(sent).not.toContain("github.com/jordanrivera")
  expect(await getSetting("contact")).toEqual({
    name: "Jordan Rivera",
    email: "jordan.rivera@example.com",
    phone: "+1 (415) 555-0134",
    address: "Oakland, California",
  })
  const rows = await query("select collection, text from chunks order by text")
  expect(rows).toEqual(extracted.facts.map((text) => ({ collection: "resume", text })))
})

test("the email or a placeholder the model gives as the address is not saved as the location", async () => {
  for (const address of ["[EMAIL]", "jordan.rivera@example.com", "[PHONE]"]) {
    await query("truncate documents, settings cascade")
    answerWith(says(JSON.stringify({ ...extracted, contact: { name: "Jordan Rivera", address } })))
    await runSkill(
      "import_document",
      { name: "resume.txt", text: resume, origin: "upload" },
      { unattended: false },
    )
    expect((await getSetting("contact"))?.address).toBeUndefined()
  }
})

test("a model call is recorded under the skill it ran in, and a chat round under none", async () => {
  answerWith(says(JSON.stringify(extracted)))
  await runSkill(
    "import_document",
    { name: "resume.txt", text: resume, origin: "upload" },
    { unattended: false },
  )
  expect(await query("select name, skill from model_calls")).toEqual([
    { name: "import-document", skill: "import_document" },
  ])
})

test("a paid step is estimated from its last runs priced at today's model, or from its usual size", async () => {
  await query("truncate tasks cascade")
  const job = "00000000-0000-4000-8000-000000000001"
  answerWith()
  // Never run here: 7,000 tokens in and 2,500 out on Sonnet's list price.
  expect(await estimate("build_resume", { jobId: job })).toEqual({ usd: 0.039 })
  // A search spends nothing worth waiting for, and a wrong input is left for running to refuse.
  expect(await estimate("find_jobs", { search: "x", titles: ["y"] })).toBeNull()
  expect(await estimate("build_resume", { jobId: "nope" })).toBeNull()

  // Six runs, each its writing and its claim check in one task, recorded on another model. The oldest is left
  // out, and the median of the five left is the one with 1,000 tokens out in all.
  for (const [index, output] of [9000, 100, 2000, 1000, 500, 3000].entries()) {
    const [{ id }] = await query<{ id: string }>(
      "insert into tasks (kind, state) values ('reply', 'done') returning id",
    )
    for (const name of ["build-resume", "check-claims"])
      await query(
        `insert into model_calls (name, skill, tier, model, task_id, unattended, input_tokens, output_tokens,
           cost_usd, created_at)
         values ($1, 'build_resume', 'mid', 'gpt-6-astra', $2, false, 500, $3, 1, now() + make_interval(secs => $4))`,
        [name, id, output / 2, index],
      )
  }
  expect(await estimate("build_resume", { jobId: job })).toEqual({ usd: 0.012 })

  // On a model with no known price, as on the user's own computer, the cost is not known.
  vi.spyOn(provider, "modelFor").mockResolvedValue({ model: answerWith(), id: "llama-local" })
  expect(await estimate("build_resume", { jobId: job })).toEqual({ usd: null })
})

test("importing the same document again saves nothing new and asks no model", async () => {
  const model = answerWith(says(JSON.stringify(extracted)))
  const input = { name: "resume.txt", text: resume, origin: "upload" }
  await runSkill("import_document", input, { unattended: false })
  expect(await runSkill("import_document", input, { unattended: false })).toMatchObject({
    collection: "resume",
    added: 0,
    duplicate: true,
  })
  expect(model.doGenerateCalls).toHaveLength(1)
})

/** The user's own page, served from here: each line of the resume as a paragraph. */
const servePage = () =>
  vi.spyOn(publicFetchModule, "publicFetch").mockImplementation(
    async () =>
      new Response(
        `<article>${resume
          .split("\n")
          .map((line) => `<p>${line}</p>`)
          .join("")}</article>`,
        { headers: { "content-type": "text/html" } },
      ) as never,
  )

test("a page is saved under its address, as the user's link to it is written, and read once", async () => {
  await changeLinks([{ url: "you.dev" }])
  servePage()
  const model = answerWith(says(JSON.stringify(extracted)))
  // The model names the page as it likes; the link it was read from decides.
  const input = { name: "Jordan's site", url: "https://www.you.dev/", origin: "chat" }

  expect(await runSkill("import_document", input, { unattended: false })).toMatchObject({
    name: "you.dev",
    added: 2,
  })
  expect(await query("select name from documents")).toEqual([{ name: "you.dev" }])
  expect(await runSkill("import_document", input, { unattended: false })).toMatchObject({
    duplicate: true,
  })
  expect(model.doGenerateCalls).toHaveLength(1)
})

test("a page read in a chat offers its own address as a link, until it is one", async () => {
  servePage()
  answerWith(says(JSON.stringify(extracted)))
  const input = { name: "site", url: "https://you.dev/", origin: "chat" }
  const first = await runSkill("import_document", input, { unattended: false })
  // Nothing becomes a row without a click.
  expect(first).toMatchObject({ links: ["https://you.dev/", "https://github.com/jordanrivera"] })
  expect((await getSetting("contact"))?.links).toBeUndefined()

  await changeLinks([{ url: "https://you.dev/" }])
  expect(await runSkill("import_document", input, { unattended: false })).toMatchObject({
    duplicate: true,
    links: ["https://github.com/jordanrivera"],
  })
})

test("a resume offers the user's own profiles and not a project or someone else's site", () => {
  const text = `${resume}
Profiles: https://www.linkedin.com/in/jordanrivera/ and github.com/jordanrivera.
Built github.com/jordanrivera/quill-ui. Mentored at https://alexkim.dev.
Portfolio: **https://jordanrivera.design**`
  const contact = { name: "Jordan Rivera", email: "jordan@example.com" }
  expect(ownLinks(text, contact)).toEqual([
    "https://github.com/jordanrivera",
    "https://www.linkedin.com/in/jordanrivera/",
    "https://jordanrivera.design",
  ])
  // A link already in the list is not offered again, however it is written.
  expect(
    ownLinks(text, { ...contact, links: [newLink("https://github.com/JordanRivera/")] }),
  ).toEqual(["https://www.linkedin.com/in/jordanrivera/", "https://jordanrivera.design"])
})

test("a PDF attached in a chat and read again from its LinkedIn row moves under the row", async () => {
  answerWith(says(JSON.stringify(extracted)))
  await runSkill(
    "import_document",
    { name: "Profile.pdf", text: resume, origin: "upload" },
    { unattended: false },
  )
  await changeLinks([{ url: "linkedin.com/in/jordanrivera" }])

  const again = await runSkill(
    "import_document",
    { name: "https://www.linkedin.com/in/jordanrivera/", text: resume, origin: "upload" },
    { unattended: false },
  )
  expect(again).toMatchObject({ name: "linkedin.com/in/jordanrivera", duplicate: true })
  expect(await query("select name from documents")).toEqual([
    { name: "linkedin.com/in/jordanrivera" },
  ])
})

test("a fact that names what the document does not is left out and shown, not saved", async () => {
  const invented = "Ran Kubernetes clusters at Ledgerly for 9 years."
  answerWith(says(JSON.stringify({ ...extracted, facts: [...extracted.facts, invented] })))

  const result = await runSkill(
    "import_document",
    { name: "resume.txt", text: resume, origin: "upload" },
    { unattended: false },
  )

  expect(result).toMatchObject({
    facts: extracted.facts,
    added: 2,
    leftOut: [{ text: invented, missing: ["Kubernetes", "9"] }],
  })
  const rows = await query("select text from chunks")
  expect(rows).toHaveLength(2)
})

test("an unknown skill and a wrong input are refused", async () => {
  await expect(runSkill("apply_everywhere", {}, { unattended: false })).rejects.toThrow(
    UnknownSkill,
  )
  await expect(
    runSkill("import_document", { name: "x", text: "", origin: "upload" }, { unattended: false }),
  ).rejects.toThrow()
})

test("in a conversation the agent saves what the user says and shows the result as a card", async () => {
  const model = new MockLanguageModelV4({
    // Every answer is read as a stream: the conversation's first round, the value the skill it calls asks
    // for, then the conversation's second round.
    doStream: [
      streamed(
        calls("import_document", {
          name: "Chat",
          text: "I used GraphQL at Ledgerly for two years",
          origin: "chat",
        }),
      ),
      streamed(
        says(
          JSON.stringify({
            collection: "other",
            facts: ["Used GraphQL at Ledgerly for two years."],
            contact: { name: "", address: "" },
          }),
        ),
      ),
      streamed(says("Saved. I now know you used GraphQL at Ledgerly for two years.")),
    ],
  })
  vi.spyOn(provider, "modelFor").mockResolvedValue({ model, id: "claude-sonnet-5-5" })
  const thread = await newThread("general", "")
  await addMessage(thread, "user", "I used GraphQL at Ledgerly for two years")
  const reported: string[] = []

  await reply(thread, {
    step: (name) => reported.push(`step ${name}`),
    saved: () => reported.push("saved"),
  })

  // The card is stored, and the page told, while the skill's step is still the one running.
  expect(reported).toEqual([
    "step retrieve",
    "step null",
    "step import_document",
    "saved",
    "step null",
  ])

  const messages = await messagesIn(thread)
  expect(
    messages.map((message) => [message.role, message.text, message.result?.kind ?? null]),
  ).toEqual([
    ["user", "I used GraphQL at Ledgerly for two years", null],
    ["agent", "", "import_document"],
    ["agent", "Saved. I now know you used GraphQL at Ledgerly for two years.", null],
  ])
  expect(messages[1].result).toMatchObject({ collection: "other", added: 1 })
  // The model is told the outcome in a few fields. The facts themselves are on the card, not in its next prompt.
  const second = JSON.stringify(model.doStreamCalls[2].prompt)
  expect(second).toContain('"saved":1')
  expect(second).not.toContain("Used GraphQL at Ledgerly for two years.")
  const [{ count }] = await query<{ count: string }>("select count(*) from chunks")
  expect(count).toBe("1")
})

test("an uploaded text file is read, and an empty one is refused", async () => {
  expect(await documentText(new File([resume], "resume.txt", { type: "text/plain" }))).toEqual({
    text: resume,
    links: [],
  })
  await expect(documentText(new File(["  "], "empty.md"))).rejects.toThrow(UnreadableDocument)
})

test("suggested positions are shown as a list to confirm, and nothing is searched or stored", async () => {
  const before = await query("select count(*) from searches")
  const result = await runSkill(
    "propose_search",
    {
      search: "Full-stack",
      titles: ["Full-Stack Engineer", " Frontend Engineer ", "Full-Stack Engineer"],
    },
    { unattended: false },
  )
  expect(result).toEqual({
    kind: "propose_search",
    search: "Full-stack",
    titles: ["Full-Stack Engineer", "Frontend Engineer"],
    country: "",
  })
  expect(await query("select count(*) from searches")).toEqual(before)
  await expect(
    runSkill("propose_search", { search: "x", titles: ["only one"] }, { unattended: false }),
  ).rejects.toThrow()
})

const structured = `Sam Lee
Software Engineer

EXPERIENCE
Team Lead, Typetech-IT, Dhaka. January 2026 to Present
- Leads delivery of client projects at Typetech-IT.
Full-Stack Developer, Typetech-IT
- Built ERP modules at Typetech-IT.

PROJECTS
Adventist Inbox | Next.js. April 2024 to Present
- Built a shared inbox for churches.`

const entry = (kind: string, title: string, fields: object, facts: string[]) => ({
  kind,
  title,
  organisation: "",
  place: "",
  starts: "",
  ends: "",
  link: "",
  ...fields,
  facts,
})

test("a resume's roles and projects are stored in its order, and a date it does not state is left out", async () => {
  answerWith(
    says(
      JSON.stringify({
        collection: "resume",
        facts: [],
        entries: [
          entry(
            "role",
            "Team Lead",
            {
              organisation: "Typetech-IT",
              place: "Dhaka",
              starts: "January 2026",
              ends: "Present",
            },
            ["Leads delivery of client projects at Typetech-IT."],
          ),
          entry(
            "role",
            "Full-Stack Developer",
            { organisation: "Typetech-IT", starts: "October 2023" },
            ["Built ERP modules at Typetech-IT."],
          ),
          entry("project", "Adventist Inbox", { organisation: "Next.js", starts: "April 2024" }, [
            "Built a shared inbox for churches.",
          ]),
        ],
        contact: { name: "Sam Lee", address: "", title: "Software Engineer" },
      }),
    ),
  )
  const result = await runSkill(
    "import_document",
    { name: "resume.pdf", text: structured, origin: "upload" },
    { unattended: false },
  )
  expect(result).toMatchObject({
    added: 3,
    leftOut: [{ text: "October 2023", missing: ["2023"] }],
    entries: [
      { kind: "role", title: "Team Lead", starts: "January 2026", ends: "Present" },
      { kind: "role", title: "Full-Stack Developer", starts: "" },
      { kind: "project", title: "Adventist Inbox", organisation: "Next.js" },
    ],
  })
  const rows = await query<{ title: string; starts: string; facts: string[] }>(
    `select e.title, e.starts, array_agg(c.text) as facts
     from entries e join chunks c on c.entry_id = e.id group by e.id order by e.position`,
  )
  expect(rows).toEqual([
    {
      title: "Team Lead",
      starts: "January 2026",
      facts: ["Leads delivery of client projects at Typetech-IT."],
    },
    { title: "Full-Stack Developer", starts: "", facts: ["Built ERP modules at Typetech-IT."] },
    {
      title: "Adventist Inbox",
      starts: "April 2024",
      facts: ["Built a shared inbox for churches."],
    },
  ])
  expect((await getSetting("contact"))?.title).toBe("Software Engineer")
})

test("a resume stored before its parts were read is read once more, and keeps the facts it gave", async () => {
  const before = {
    collection: "resume",
    facts: [
      "Leads delivery of client projects at Typetech-IT.",
      "Built ERP modules at Typetech-IT.",
    ],
    contact: { name: "Sam Lee", address: "" },
  }
  const model = answerWith(
    says(JSON.stringify(before)),
    says(
      JSON.stringify({
        collection: "resume",
        facts: [],
        entries: [
          entry("role", "Team Lead", { organisation: "Typetech-IT" }, [before.facts[0]]),
          entry("role", "Full-Stack Developer", { organisation: "Typetech-IT" }, [before.facts[1]]),
          entry("project", "Adventist Inbox", {}, ["Built a shared inbox for churches."]),
        ],
        contact: { name: "Sam Lee", address: "", title: "" },
      }),
    ),
  )
  const input = { name: "resume.pdf", text: structured, origin: "upload" }
  await runSkill("import_document", input, { unattended: false })
  // As before entries existed: stored as facts with no entry, and its parts never asked for.
  await query("update documents set entries_read = false")
  const ids = await query<{ id: string; text: string }>("select id, text from chunks order by text")

  expect(await runSkill("import_document", input, { unattended: false })).toMatchObject({
    added: 1,
    duplicate: false,
  })
  // The model was shown the facts already saved, so a fact that says the same is written the same.
  expect(JSON.stringify(model.doGenerateCalls[1].prompt)).toContain(before.facts[1])
  const filed = await query<{ id: string; text: string; title: string }>(
    `select c.id, c.text, e.title from chunks c join entries e on e.id = c.entry_id order by e.position`,
  )
  expect(filed).toEqual([
    { ...ids.find((one) => one.text === before.facts[0]), title: "Team Lead" },
    { ...ids.find((one) => one.text === before.facts[1]), title: "Full-Stack Developer" },
    {
      id: expect.any(String),
      text: "Built a shared inbox for churches.",
      title: "Adventist Inbox",
    },
  ])

  // Read once: the same resume again is already saved, and asks no model.
  expect(await runSkill("import_document", input, { unattended: false })).toMatchObject({
    duplicate: true,
  })
  expect(model.doGenerateCalls).toHaveLength(2)
})
