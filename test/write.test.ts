import { MockLanguageModelV4 } from "ai/test"
import { beforeEach, expect, test, vi } from "vitest"

import * as provider from "@/lib/ai/provider"
import { query } from "@/lib/db/client"
import * as http from "@/lib/jobs/http"
import type { Entry } from "@/lib/knowledge/entries"
import { ingest } from "@/lib/knowledge/ingest"
import type { Fact } from "@/lib/knowledge/retrieve"
import { runSkill } from "@/lib/skills"
import { checkClaims, placed } from "@/lib/skills/check-claims"
import { writeDocument } from "@/lib/skills/write"
import { writtenDocument } from "@/lib/applications/document"
import { fitOnePage } from "@/lib/applications/fit"
import { renderPdf } from "@/lib/applications/pdf"
import { extractText } from "unpdf"

import * as fixture from "./fixtures/resume-entries"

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

function answerWith(written: unknown, verdicts: unknown) {
  const model = new MockLanguageModelV4({ doGenerate: [says(written), says({ verdicts })] })
  vi.spyOn(provider, "modelFor").mockResolvedValue({ model, id: "claude-sonnet-5-5" })
  return model
}

const context = { unattended: false }
let jobId: string
const labelOf = (model: MockLanguageModelV4, fact: string) =>
  JSON.stringify(model.doGenerateCalls[0].prompt).match(new RegExp(`(F\\d+): ${fact}`))?.[1]

beforeEach(async () => {
  vi.restoreAllMocks()
  await query("truncate searches, jobs, documents, entries, model_calls, retrievals cascade")
  await ingest({
    collection: "resume",
    origin: "upload",
    name: "resume.pdf",
    content: "resume",
    facts: ["Led the design system at Ledgerly", "Mentored three engineers at Ledgerly"],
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
          description: "Own our design system and mentor engineers.",
        },
      ],
    } as never
  })
  await runSkill("find_jobs", { search: "Frontend", titles: ["Frontend Engineer"] }, context)
  ;[{ id: jobId }] = await query<{ id: string }>("select id from jobs")
})

test("a resume keeps only lines proven by a fact they cite, and says what it removed", async () => {
  const model = answerWith(
    {
      summary: [
        { text: "Led Ledgerly's design system.", facts: ["F1", "F2"] },
        { text: "Managed a team of 40 engineers.", facts: ["F1", "F2"] },
        { text: "Fluent in Kubernetes.", facts: ["F9"] },
        { text: "Won an industry award.", facts: [] },
      ],
      skills: [],
      entries: [],
    },
    [
      { line: 1, verdict: "supported", reason: "Stated." },
      { line: 2, verdict: "unsupported", reason: "No fact gives a team of 40." },
      { line: 3, verdict: "supported", reason: "Fine." },
      { line: 4, verdict: "supported", reason: "Fine." },
    ],
  )

  const result = await runSkill("build_resume", { jobId }, context)

  if (result.kind !== "build_resume") throw new Error("wrong kind")
  expect(result.document.sections).toHaveLength(1)
  expect(result.document.sections[0].lines.map((one) => one.text)).toEqual([
    "Led Ledgerly's design system.",
  ])
  expect(result.document.sections[0].lines[0].evidence.map((fact) => fact.source.name)).toEqual([
    "resume.pdf",
    "resume.pdf",
  ])
  expect(result.removed).toEqual([
    { text: "Managed a team of 40 engineers.", reason: "No fact gives a team of 40." },
    { text: "Fluent in Kubernetes.", reason: "It cites no fact." },
    { text: "Won an industry award.", reason: "It cites no fact." },
  ])
  expect(labelOf(model, "Led the design system at Ledgerly")).toMatch(/^F[12]$/)
  expect(JSON.stringify(model.doGenerateCalls[1].prompt)).toContain(
    "Line 4: Won an industry award.\\n  cites nothing",
  )

  const [stored] = await query<{ stage: string; lines: number; removed: number }>(
    `select stage, jsonb_array_length(resume->'sections'->0->'lines') as lines,
            jsonb_array_length(claim_check->'resume'->'removed') as removed
     from applications`,
  )
  expect(stored).toEqual({ stage: "written", lines: 1, removed: 3 })
  const calls = await query("select name, tier from model_calls order by created_at")
  expect(calls).toEqual([
    { name: "build-resume", tier: "mid" },
    { name: "check-claims", tier: "mid" },
  ])
})

test("a document records no retrieval, since nothing learns from a writer's", async () => {
  answerWith(
    {
      summary: [{ text: "Led Ledgerly's design system.", facts: ["F1", "F2"] }],
      skills: [],
      entries: [],
    },
    [{ line: 1, verdict: "supported", reason: "Stated." }],
  )

  await runSkill("build_resume", { jobId }, context)

  expect(await query("select site from retrievals")).toEqual([])
})

test("a cover letter keeps lines that claim nothing, and joins the resume on one application", async () => {
  answerWith({ summary: [], skills: [], entries: [] }, [])
  await runSkill("build_resume", { jobId }, context)

  answerWith(
    {
      sections: [
        {
          heading: "",
          lines: [
            { text: "Dear Quillstack team,", facts: [] },
            { text: "I mentored three engineers at Ledgerly.", facts: ["F1", "F2"] },
            { text: "I have always been passionate about fintech.", facts: [] },
          ],
        },
      ],
    },
    [
      { line: 1, verdict: "no_claim", reason: "A greeting." },
      { line: 2, verdict: "supported", reason: "Stated." },
      { line: 3, verdict: "unsupported", reason: "No fact says this." },
    ],
  )
  const result = await runSkill("write_cover_letter", { jobId }, context)

  if (result.kind !== "write_cover_letter") throw new Error("wrong kind")
  expect(result.document.sections[0].lines.map((one) => [one.text, one.evidence.length])).toEqual([
    ["Dear Quillstack team,", 0],
    ["I mentored three engineers at Ledgerly.", 2],
  ])
  expect(result.removed.map((one) => one.text)).toEqual([
    "I have always been passionate about fintech.",
  ])
  const rows = await query<{ has_resume: boolean; has_letter: boolean; checks: string[] }>(
    `select resume is not null as has_resume, cover_letter is not null as has_letter,
            array(select jsonb_object_keys(claim_check) order by 1) as checks
     from applications`,
  )
  expect(rows).toEqual([{ has_resume: true, has_letter: true, checks: ["cover_letter", "resume"] }])
})

test("a line the checker passed is still removed when it states a number or name its facts do not", async () => {
  answerWith(
    {
      summary: [
        { text: "Mentored 12 engineers at Ledgerly.", facts: ["F1", "F2"] },
        { text: "Led the design system at Ledgerly and Stripe.", facts: ["F1", "F2"] },
        { text: "Mentored three engineers, as Quillstack asks.", facts: ["F1", "F2"] },
      ],
      skills: [],
      entries: [],
    },
    [
      { line: 1, verdict: "supported", reason: "Fine." },
      { line: 2, verdict: "supported", reason: "Fine." },
      { line: 3, verdict: "supported", reason: "Fine." },
    ],
  )

  const result = await runSkill("build_resume", { jobId }, context)

  if (result.kind !== "build_resume") throw new Error("wrong kind")
  expect(result.document.sections[0].lines.map((one) => one.text)).toEqual([
    "Mentored three engineers, as Quillstack asks.",
  ])
  expect(result.removed).toEqual([
    {
      text: "Mentored 12 engineers at Ledgerly.",
      reason: "It states 12, which the facts it cites do not.",
    },
    {
      text: "Led the design system at Ledgerly and Stripe.",
      reason: "It states Stripe, which the facts it cites do not.",
    },
  ])
})

test("a document already written is shown again without a model, unless the user asks for a new one", async () => {
  const draft = {
    summary: [{ text: "Led Ledgerly's design system.", facts: ["F1", "F2"] }],
    skills: [],
    entries: [],
  }
  const verdicts = [{ line: 1, verdict: "supported", reason: "Stated." }]
  const model = answerWith(draft, verdicts)
  const first = await runSkill("build_resume", { jobId }, context)

  expect(await runSkill("build_resume", { jobId }, context)).toEqual(first)
  expect(model.doGenerateCalls).toHaveLength(2)

  const asked = answerWith(draft, verdicts)
  await runSkill("build_resume", { jobId, again: true }, context)
  expect(asked.doGenerateCalls).toHaveLength(2)
})

test("a job that no search found is written for like any other", async () => {
  await query("truncate searches cascade")
  answerWith(
    {
      summary: [{ text: "Led a design system.", facts: ["F1", "F2"] }],
      skills: [],
      entries: [],
    },
    [{ line: 1, verdict: "supported", reason: "Stated." }],
  )

  const result = await runSkill("build_resume", { jobId }, context)

  expect(result).toMatchObject({ kind: "build_resume", jobId, company: "Quillstack" })
  expect(await query("select stage from applications")).toEqual([{ stage: "written" }])
})

test("a line under a role that rests on a project's fact is removed, naming both, and no checker reads it", async () => {
  const fact = (id: string, text: string, entryId: string | null) => ({
    id,
    text,
    collection: "resume" as const,
    source: { name: "resume.pdf", origin: "upload" },
    entryId,
    score: 1,
  })
  const facts = new Map([
    ["F1", fact("f1", "Built modular REST APIs with Express at Brightline Labs", "role-1")],
    ["F2", fact("f2", "Built real-time messaging in Parish Inbox with Socket.IO", "project-1")],
    ["F3", fact("f3", "Has used AWS in a project", null)],
  ])
  const header = { place: "", starts: "", ends: "", link: "" }
  const role = {
    ...header,
    id: "role-1",
    title: "Full-Stack Developer",
    organisation: "Brightline Labs",
  }
  const model = new MockLanguageModelV4({
    doGenerate: [
      says({
        verdicts: [
          { line: 1, verdict: "supported", reason: "" },
          { line: 2, verdict: "supported", reason: "" },
        ],
      }),
    ],
  })
  vi.spyOn(provider, "modelFor").mockResolvedValue({ model, id: "claude-sonnet-5-5" })

  const { document, removed } = await checkClaims(
    {
      sections: [
        {
          heading: "Summary",
          kind: "summary",
          lines: [{ text: "Has used AWS in a project", facts: ["F3"] }],
          entries: [],
        },
        {
          heading: "Experience",
          kind: "roles",
          lines: [],
          entries: [
            {
              ...role,
              starts: "October 2023",
              ends: "December 2025",
              lines: [
                { text: "Built modular REST APIs with Express", facts: ["F1"] },
                { text: "Built real-time messaging with Socket.IO", facts: ["F2"] },
                { text: "Used AWS in projects", facts: ["F3"] },
              ],
            },
          ],
        },
      ],
    },
    facts,
    context,
    {
      entries: new Map([
        ["project-1", "Parish Inbox"],
        ["role-1", "Full-Stack Developer at Brightline Labs"],
      ]),
    },
  )

  expect(removed).toEqual([
    {
      text: "Built real-time messaging with Socket.IO",
      reason: "It rests on a fact about Parish Inbox, not Full-Stack Developer at Brightline Labs.",
    },
    {
      text: "Used AWS in projects",
      reason:
        "It rests on a fact that belongs to no role or project, not Full-Stack Developer at Brightline Labs.",
    },
  ])
  const asked = JSON.stringify(model.doGenerateCalls[0].prompt)
  expect(asked).not.toContain("Socket.IO")
  expect(asked).toContain(
    "under: Full-Stack Developer at Brightline Labs, October 2023 to December 2025",
  )
  expect(document.sections[1].entries[0]).toMatchObject({
    title: "Full-Stack Developer",
    lines: [{ text: "Built modular REST APIs with Express" }],
  })
})

const labelsIn = (prompt: string) => ({
  entry: (name: string) => prompt.match(new RegExp(`(E\\d+): \\w+, ${name}`))?.[1] ?? "E0",
  fact: (start: string) => prompt.match(new RegExp(`(F\\d+): ${start}`))?.[1] ?? "F0",
})

test("a resume is cut from the base: every role with the entry's own header, at most three projects and bullets", async () => {
  await query("truncate documents, entries cascade")
  const more = (title: string) => ({
    kind: "project" as const,
    title,
    organisation: "TypeScript",
    place: "",
    starts: "",
    ends: "",
    link: "",
    facts: [`Built ${title} in TypeScript`],
  })
  await ingest({
    collection: "resume",
    origin: "upload",
    name: "resume.pdf",
    content: fixture.text,
    facts: [],
    entries: [...fixture.entries, more("Ledger Lens"), more("Tide Tables")],
  })
  const model = new MockLanguageModelV4({
    doGenerate: async ({ prompt }) => {
      const text = JSON.stringify(prompt)
      if (text.includes("Line 1:")) {
        const count = text.match(/Line \d+:/g)!.length
        return says({
          verdicts: Array.from({ length: count }, (_, at) => ({
            line: at + 1,
            verdict: "supported",
            reason: "",
          })),
        })
      }
      const { entry, fact } = labelsIn(text)
      const starts: Record<string, string> = {
        "Parish Inbox": "Serves as primary",
        "Next.js 16 Internationalization": "Implemented typed i18n",
        "Ledger Lens": "Built Ledger Lens",
        "Tide Tables": "Built Tide Tables",
      }
      const bullet = (start: string, words: string) => ({ text: words, facts: [fact(start)] })
      return says({
        summary: [
          bullet(
            "Team Lead / Software Engineer with 3",
            "Team lead with 3+ years of full-stack delivery.",
          ),
        ],
        skills: [
          {
            group: "Languages & Frontend",
            items: ["Next.js", "React", "TypeScript", "Rust"],
            facts: [fact("Languages")],
          },
        ],
        entries: [
          {
            entry: entry("Full-Stack Developer at Brightline Labs"),
            lines: [
              bullet(
                "Worked as Full-Stack Developer",
                "Full-Stack Developer, Brightline Labs, October 2023 – December 2025",
              ),
              bullet(
                "Delivered 3",
                "Delivered 3+ applications across housing, e-commerce and parking.",
              ),
              bullet(
                "Built responsive",
                "Built modular REST APIs with Next.js, React and Express.",
              ),
              bullet(
                "Collaborated",
                "Turned Figma designs into production features with designers.",
              ),
            ],
          },
          ...["Parish Inbox", "Next.js 16 Internationalization", "Ledger Lens", "Tide Tables"].map(
            (name) => ({
              entry: entry(name),
              lines: [bullet(starts[name], `Built ${name}.`)],
            }),
          ),
        ],
      })
    },
  })
  vi.spyOn(provider, "modelFor").mockResolvedValue({ model, id: "claude-sonnet-5-5" })

  const result = await runSkill("build_resume", { jobId }, context)
  if (result.kind !== "build_resume") throw new Error("wrong kind")
  const { sections } = result.document

  expect(sections.map((section) => section.heading)).toEqual([
    "Summary",
    "Technical Skills",
    "Experience",
    "Projects",
    "Education",
  ])
  expect(sections[1].lines.map((one) => one.text)).toEqual([
    "Languages & Frontend: Next.js, React, TypeScript",
    "Backend & Data: Node.js, Express, REST APIs, WebSockets, PostgreSQL, MongoDB, Drizzle ORM",
    "Architecture & Quality: Microservices, Server Components, Internationalization, SEO, JWT",
    "Delivery & Tools: Bun, Vercel, Git, lint/build automation",
  ])
  const [lead, fullStack] = sections[2].entries
  expect(lead).toMatchObject({
    title: "Team Lead / Software Engineer",
    starts: "January 2026",
  })
  expect(lead.lines.map((one) => one.text)).toEqual([
    "Leads cross-functional delivery of client web applications and microservices at Brightline Labs using Next.js, React, TypeScript, and Express since January 2026.",
    "Owns planning, architecture, code and UI reviews, and releases at Brightline Labs while working directly with clients to turn requirements and Figma designs into production features.",
    "Sets UI/UX standards, mentors and trains developers, and helped publish 2 UI/UX themes on UI8 while preparing an Envato-ready theme pipeline at Brightline Labs.",
  ])
  expect(fullStack).toMatchObject({
    title: "Full-Stack Developer",
    organisation: "Brightline Labs",
    place: "Porto, Portugal",
    starts: "October 2023",
    ends: "December 2025",
  })
  expect(fullStack.lines.length).toBeLessThanOrEqual(3)
  expect(sections[3].entries.length).toBeLessThanOrEqual(3)
  expect(sections[3].entries.map((one) => one.lines.length)).toEqual([3, 3, 1])
  expect(sections[4].entries[0]).toMatchObject({ title: "Northgate University", lines: [] })
  const asked = JSON.stringify(model.doGenerateCalls[0].prompt)
  expect(asked).toContain(
    "role, Full-Stack Developer at Brightline Labs, October 2023 to December 2025",
  )
})

test("a resume too long for a page is fitted: projects go first, then the longest entries' last lines, a role keeps one", async () => {
  const line = (text: string) => ({ text, evidence: [] })
  const header = { organisation: "Brightline Labs", place: "Porto, Portugal", link: "" }
  const bullets = (what: string, count: number) =>
    Array.from({ length: count }, (_, at) =>
      line(
        `${what} ${at + 1}: delivered client web applications with Next.js, React and TypeScript for housing teams, and owned planning, code reviews and releases with the clients who asked for them.`,
      ),
    )
  const long = writtenDocument.parse({
    sections: [
      {
        heading: "Summary",
        kind: "summary",
        lines: [line("Team lead."), line("Mentors developers.")],
      },
      {
        heading: "Experience",
        kind: "roles",
        entries: [
          {
            ...header,
            title: "Team Lead",
            starts: "January 2026",
            ends: "Present",
            lines: bullets("Lead", 10),
          },
          {
            ...header,
            title: "Full-Stack Developer",
            starts: "October 2023",
            ends: "December 2025",
            lines: bullets("Built", 10),
          },
        ],
      },
      {
        heading: "Projects",
        kind: "projects",
        entries: ["Parish Inbox", "Ledger Lens", "Tide Tables"].map((title) => ({
          ...header,
          title,
          organisation: "TypeScript",
          starts: "",
          ends: "",
          lines: bullets(title, 3),
        })),
      },
    ],
  })

  const { document, trimmed, pages } = await fitOnePage(long, { name: "Rowan Ashby" })

  expect(pages).toBe(1)
  const [, roles, projects] = document.sections
  expect(projects.entries.map((entry) => entry.title)).toEqual(["Parish Inbox", "Ledger Lens"])
  expect(trimmed.slice(0, 3)).toEqual(bullets("Tide Tables", 3).map((one) => one.text))
  for (const role of roles.entries) expect(role.lines.length).toBeGreaterThanOrEqual(1)
  const kept = document.sections.reduce(
    (sum, section) =>
      sum +
      section.lines.length +
      section.entries.reduce((all, entry) => all + entry.lines.length, 0),
    0,
  )
  expect(kept + trimmed.length).toBe(2 + 20 + 9)
  const read = await extractText(new Uint8Array(await renderPdf("resume", document, {})))
  expect(read.totalPages).toBe(1)
})

test("a fact two lines cite is sent to the checker once, and each line names the labels it cites", async () => {
  const fact = (id: string, text: string) => ({
    id,
    text,
    collection: "resume" as const,
    source: { name: "resume.pdf", origin: "upload" },
    entryId: null,
    score: 1,
  })
  const facts = new Map([
    ["F1", fact("f1", "Built GraphQL data layers at Ledgerly")],
    ["F2", fact("f2", "Mentored three engineers at Ledgerly")],
  ])
  const model = new MockLanguageModelV4({
    doGenerate: [
      says({
        verdicts: [
          { line: 1, verdict: "supported", reason: "" },
          { line: 2, verdict: "supported", reason: "" },
        ],
      }),
    ],
  })
  vi.spyOn(provider, "modelFor").mockResolvedValue({ model, id: "claude-sonnet-5-5" })

  const { document, removed } = await checkClaims(
    placed({
      sections: [
        {
          heading: "Summary",
          lines: [
            { text: "Built GraphQL data layers at Ledgerly.", facts: ["F1"] },
            {
              text: "Built GraphQL data layers and mentored three engineers.",
              facts: ["F2", "F1"],
            },
          ],
        },
      ],
    }),
    facts,
    context,
  )

  const asked = JSON.stringify(model.doGenerateCalls[0].prompt)
  expect(asked.split("Built GraphQL data layers at Ledgerly\\n")).toHaveLength(2)
  expect(asked).toContain(
    "Line 2: Built GraphQL data layers and mentored three engineers.\\n  cites: F2, F1",
  )
  expect(removed).toEqual([])
  expect(document.sections[0].lines[1].evidence.map((one) => one.factId)).toEqual(["f2", "f1"])
})

type Given = { kind: Entry["kind"]; title: string; facts: string[]; repository?: boolean }
function given(entries: Given[], loose: string[] = []) {
  const base: Entry[] = entries.map(({ facts: texts, repository = false, ...entry }, position) => ({
    ...entry,
    id: `entry-${position}`,
    position,
    organisation: "",
    place: "",
    starts: "",
    ends: "",
    link: "",
    hidden: false,
    repository,
    facts: texts.map((text, at) => ({
      id: `entry-${position}-fact-${at}`,
      text,
      collection: repository ? "github" : "resume",
      source: { name: "resume.pdf", origin: "upload" },
      entryId: `entry-${position}`,
      score: 1,
    })),
  }))
  const unfiled: Fact[] = loose.map((text, at) => ({
    id: `loose-${at}`,
    text,
    collection: "other",
    source: { name: "Answered by you", origin: "question" },
    entryId: null,
    score: 1,
  }))
  return { base, close: [...base.flatMap((entry) => entry.facts), ...unfiled] }
}

function cutWith(write: (labels: ReturnType<typeof labelsIn>) => unknown, rejects?: RegExp) {
  const model = new MockLanguageModelV4({
    doGenerate: async ({ prompt }) => {
      const text = JSON.stringify(prompt)
      if (!text.includes("Line 1:")) return says(write(labelsIn(text)))
      return says({
        verdicts: text
          .split(/Line \d+:/)
          .slice(1)
          .map((line, at) => ({
            line: at + 1,
            verdict: rejects?.test(line.split("\\n")[0]) ? "unsupported" : "supported",
            reason: rejects?.test(line.split("\\n")[0]) ? "Filed under the wrong role." : "",
          })),
      })
    },
  })
  vi.spyOn(provider, "modelFor").mockResolvedValue({ model, id: "claude-sonnet-5-5" })
}

const posting = { title: "Engineer", company: "Quillstack", description: "Build things." }
const everyEntry = ({ entry, fact }: ReturnType<typeof labelsIn>) => ({
  summary: [{ text: "Builds web products.", facts: [fact("Builds web products")] }],
  skills: [{ group: "Frontend", items: ["React"], facts: [fact("Frontend: React")] }],
  entries: [
    {
      entry: entry("Engineer"),
      lines: [{ text: "Built ERP modules.", facts: [fact("Built ERP")] }],
    },
    ...["quill-ui", "Parish Inbox"].map((name) => ({
      entry: entry(name),
      lines: [{ text: `Built ${name}.`, facts: [fact(`Built ${name}`)] }],
    })),
  ],
})

test("a resume's sections follow the uploaded resume's order, wherever its repositories sit", async () => {
  cutWith(everyEntry)
  const { document } = await writeDocument(
    "resume",
    posting,
    context,
    given([
      { kind: "project", title: "quill-ui", facts: ["Built quill-ui"], repository: true },
      { kind: "summary", title: "Summary", facts: ["Builds web products"] },
      { kind: "skills", title: "Frontend", facts: ["Frontend: React"] },
      { kind: "role", title: "Engineer", facts: ["Built ERP modules"] },
      { kind: "project", title: "Parish Inbox", facts: ["Built Parish Inbox"] },
      { kind: "education", title: "State University", facts: [] },
    ]),
  )
  expect(document.sections.map((section) => section.kind)).toEqual([
    "summary",
    "skills",
    "roles",
    "projects",
    "education",
  ])
})

test("a resume that lists education first keeps it first, and one with no upload takes the usual order", async () => {
  cutWith(everyEntry)
  const graduate = await writeDocument(
    "resume",
    posting,
    context,
    given(
      [
        { kind: "project", title: "quill-ui", facts: ["Built quill-ui"], repository: true },
        { kind: "education", title: "State University", facts: [] },
        { kind: "project", title: "Parish Inbox", facts: ["Built Parish Inbox"] },
        { kind: "role", title: "Engineer", facts: ["Built ERP modules"] },
      ],
      ["Builds web products", "Frontend: React"],
    ),
  )
  expect(graduate.document.sections.map((section) => section.kind)).toEqual([
    "summary",
    "skills",
    "education",
    "projects",
    "roles",
  ])

  const repositoriesOnly = await writeDocument(
    "resume",
    posting,
    context,
    given(
      [{ kind: "project", title: "quill-ui", facts: ["Built quill-ui"], repository: true }],
      ["Builds web products", "Frontend: React"],
    ),
  )
  expect(repositoriesOnly.document.sections.map((section) => section.kind)).toEqual([
    "summary",
    "skills",
    "projects",
  ])
})

test("a skill group the resume does not have is never drawn: its skills join the resume's own groups", async () => {
  cutWith(({ fact }) => ({
    summary: [],
    skills: [
      {
        group: "Cloud",
        items: ["AWS", "Firebase"],
        facts: [fact("Has used AWS"), fact("Has used Firebase")],
      },
      {
        group: "Backend and Data",
        items: ["Node.js", "PostgreSQL"],
        facts: [fact("Backend & Data")],
      },
      { group: "Ways of working", items: ["Mentoring"], facts: [fact("Mentors")] },
    ],
    entries: [],
  }))
  const { document } = await writeDocument(
    "resume",
    posting,
    context,
    given(
      [
        {
          kind: "skills",
          title: "Backend & Data",
          facts: ["Backend & Data: Node.js, PostgreSQL, MongoDB"],
        },
        {
          kind: "skills",
          title: "Delivery & Tools",
          facts: ["Delivery & Tools: Bun, Vercel, Git"],
        },
      ],
      ["Has used AWS in a project", "Has used Firebase in a project", "Mentors developers"],
    ),
  )
  const skills = document.sections.find((section) => section.kind === "skills")
  expect(skills?.lines.map((one) => one.text)).toEqual([
    "Backend & Data: Node.js, PostgreSQL, Firebase",
    "Delivery & Tools: AWS",
  ])
})

const checkerSays = (verdicts: unknown) => {
  const model = new MockLanguageModelV4({ doGenerate: [says({ verdicts })] })
  vi.spyOn(provider, "modelFor").mockResolvedValue({ model, id: "claude-sonnet-5-5" })
  return model
}
const graphql: Fact = {
  id: "fact-graphql",
  text: "Built GraphQL data layers for the invoicing products at Ledgerly.",
  collection: "resume",
  source: { name: "resume.pdf", origin: "upload" },
  entryId: null,
  score: 1,
}

test("a label from the resume's own groups claims nothing: only the skills after it are checked", async () => {
  checkerSays([{ line: 1, verdict: "supported", reason: "GraphQL is stated." }])
  const { document, removed } = await checkClaims(
    {
      sections: [
        {
          heading: "Technical Skills",
          kind: "skills",
          lines: [{ text: "Data and APIs: GraphQL", facts: ["F1"], quietLabel: "Data and APIs" }],
          entries: [],
        },
      ],
    },
    new Map([["F1", graphql]]),
    context,
  )
  expect(removed).toEqual([])
  expect(document.sections[0].lines.map((one) => one.text)).toEqual(["Data and APIs: GraphQL"])
})

test("only the job's own title and company claim nothing; the rest of a line is checked", async () => {
  checkerSays([
    { line: 1, verdict: "no_claim", reason: "It names the job." },
    { line: 2, verdict: "no_claim", reason: "It names the job." },
    { line: 3, verdict: "supported", reason: "GraphQL is stated." },
  ])
  const { document, removed } = await checkClaims(
    placed({
      sections: [
        {
          heading: "",
          lines: [
            { text: "I am applying for the Senior Engineer role at Acme.", facts: [] },
            { text: "As a Senior Engineer at heart, I'd love to join Acme.", facts: [] },
            { text: "At Ledgerly I built GraphQL data layers, as Acme asks.", facts: ["F1"] },
          ],
        },
      ],
    }),
    new Map([["F1", graphql]]),
    context,
    { job: { title: "Senior Engineer", company: "Acme" } },
  )
  expect(document.sections[0].lines.map((one) => one.text)).toEqual([
    "I am applying for the Senior Engineer role at Acme.",
    "At Ledgerly I built GraphQL data layers, as Acme asks.",
  ])
  expect(removed.map((one) => one.text)).toEqual([
    "As a Senior Engineer at heart, I'd love to join Acme.",
  ])
})

test("a role or project the writer gives by name or by its label line keeps its lines, beside a fact of no entry", async () => {
  cutWith(({ entry, fact }) => ({
    summary: [{ text: "Builds web products.", facts: [fact("Builds web products")] }],
    skills: [],
    entries: [
      {
        entry: "Engineer at Typetech, January 2026 to Present",
        lines: [{ text: "Built ERP modules.", facts: [fact("Built ERP")] }],
      },
      {
        entry: ` ${entry("Parish Inbox")}: project, Parish Inbox`,
        lines: [{ text: "Built Parish Inbox.", facts: [fact("Built Parish")] }],
      },
    ],
  }))
  const { base, close } = given(
    [
      { kind: "summary", title: "Summary", facts: ["Builds web products"] },
      { kind: "role", title: "Engineer", facts: ["Built ERP modules"] },
      { kind: "project", title: "Parish Inbox", facts: ["Built Parish Inbox"] },
    ],
    ["Has worked with HTML, CSS, and JavaScript"],
  )
  base[1] = { ...base[1], organisation: "Typetech", starts: "January 2026", ends: "Present" }
  const { document, removed } = await writeDocument("resume", posting, context, { base, close })
  const lines = (kind: string) =>
    document.sections
      .filter((section) => section.kind === kind)
      .flatMap((section) => section.entries.flatMap((entry) => entry.lines.map((one) => one.text)))
  expect(lines("roles")).toEqual(["Built ERP modules."])
  expect(lines("projects")).toEqual(["Built Parish Inbox."])
  expect(removed).toEqual([])
})

test("a line dropped before the claim check is listed with its reason", async () => {
  cutWith(({ entry, fact }) => ({
    summary: [],
    skills: [],
    entries: [
      {
        entry: entry("Engineer"),
        lines: ["one", "two", "three", "four"].map((at) => ({
          text: `Built ERP module ${at}.`,
          facts: [fact("Built ERP")],
        })),
      },
      { entry: "Somewhere else", lines: [{ text: "Ran a bakery.", facts: [] }] },
      { entry: entry("State University"), lines: [{ text: "Studied hard.", facts: [] }] },
    ],
  }))
  const { removed } = await writeDocument(
    "resume",
    posting,
    context,
    given([
      { kind: "role", title: "Engineer", facts: ["Built ERP modules"] },
      { kind: "education", title: "State University", facts: [] },
    ]),
  )
  expect(removed).toEqual([
    { text: "Built ERP module four.", reason: "Only 3 lines are kept under one entry." },
    {
      text: "Ran a bakery.",
      reason:
        'Couldn\'t tell which entry this line belongs to: it was written under "Somewhere else".',
    },
    { text: "Studied hard.", reason: "Education shows its school, degree and dates only." },
  ])
})

test("a job that matches almost nothing still gets the resume at its best: every role with lines, projects, skills", async () => {
  cutWith(() => ({ summary: [], skills: [], entries: [] }))
  const { base, close } = given([
    { kind: "summary", title: "Summary", facts: ["Builds web products for clients"] },
    { kind: "skills", title: "Frontend", facts: ["Frontend: React, TypeScript"] },
    {
      kind: "role",
      title: "Engineer",
      facts: [
        "Worked as Engineer at Typetech from 2021 to 2024.",
        "Built ERP modules for retail clients",
        "Ran the weekly release train",
      ],
    },
    { kind: "role", title: "Developer", facts: ["Built booking flows in React"] },
    { kind: "project", title: "Parish Inbox", facts: ["Built Parish Inbox"] },
    { kind: "project", title: "quill-ui", facts: ["Built quill-ui"], repository: true },
    { kind: "project", title: "tide-tables", facts: ["Built tide-tables"], repository: true },
    { kind: "education", title: "State University", facts: [] },
  ])
  base[2] = { ...base[2], organisation: "Typetech", starts: "2021", ends: "2024" }
  const nursing = {
    title: "Registered Nurse, Intensive Care",
    company: "St Hild's Hospital",
    description: "Care for critically ill patients. Requires an RN licence and ACLS.",
  }
  const { document } = await writeDocument("resume", nursing, context, { base, close })
  const section = (kind: string) => document.sections.find((one) => one.kind === kind)
  expect(document.sections.map((one) => one.kind)).toEqual([
    "summary",
    "skills",
    "roles",
    "projects",
    "education",
  ])
  expect(section("summary")?.lines.map((one) => one.text)).toEqual([
    "Builds web products for clients",
  ])
  expect(section("skills")?.lines.map((one) => one.text)).toEqual(["Frontend: React, TypeScript"])
  expect(
    section("roles")?.entries.map((one) => [one.title, one.lines.map((line) => line.text)]),
  ).toEqual([
    ["Engineer", ["Built ERP modules for retail clients", "Ran the weekly release train"]],
    ["Developer", ["Built booking flows in React"]],
  ])
  expect(section("projects")?.entries.length).toBe(2)
  for (const project of section("projects")?.entries ?? [])
    expect(project.lines.length).toBeGreaterThan(0)
  for (const line of document.sections.flatMap((one) => [
    ...one.lines,
    ...one.entries.flatMap((entry) => entry.lines),
  ]))
    expect(line.evidence.map((one) => one.text)).toEqual([line.text])
})

test("a skill group the writer names is checked whole, label too", async () => {
  cutWith(({ fact }) => ({
    summary: [],
    skills: [
      { group: "Kubernetes in production", items: ["React"], facts: [fact("Built the booking")] },
    ],
    entries: [],
  }))
  const { document, removed } = await writeDocument(
    "resume",
    posting,
    context,
    given([], ["Built the booking flow in React"]),
  )
  expect(document.sections.find((section) => section.kind === "skills")).toBeUndefined()
  expect(removed.map((one) => one.reason)).toEqual([
    "It states Kubernetes, which the facts it cites do not.",
  ])
})

test("a label the writer names that only says a kind of skill claims nothing", async () => {
  cutWith(({ fact }) => ({
    summary: [],
    skills: [{ group: "Frontend and Tools", items: ["React"], facts: [fact("Built the booking")] }],
    entries: [],
  }))
  const { document, removed } = await writeDocument(
    "resume",
    posting,
    context,
    given([], ["Built the booking flow in React"]),
  )
  expect(removed).toEqual([])
  expect(document.sections.find((section) => section.kind === "skills")?.lines).toMatchObject([
    { text: "Frontend and Tools: React" },
  ])
})

test("a fact the floor adds goes through the claim check, and a line the check removes stays removed", async () => {
  cutWith(() => ({ summary: [], skills: [], entries: [] }), /bakery/)
  const { base, close } = given([
    {
      kind: "role",
      title: "Engineer",
      facts: ["Built ERP modules for retail clients", "Ran a bakery on weekends"],
    },
  ])
  const { document, removed } = await writeDocument("resume", posting, context, { base, close })
  const roles = document.sections.find((one) => one.kind === "roles")
  expect(roles?.entries[0].lines.map((one) => one.text)).toEqual([
    "Built ERP modules for retail clients",
  ])
  expect(removed).toEqual([
    { text: "Ran a bakery on weekends", reason: "Filed under the wrong role." },
  ])
})

test("the job's company is exempt only as a whole word, so a name it is part of is still checked", async () => {
  checkerSays([{ line: 1, verdict: "supported", reason: "GraphQL is stated." }])
  const { removed } = await checkClaims(
    placed({
      sections: [
        {
          heading: "",
          lines: [{ text: "At Ledgerly I built GraphQL dashboards in Metabase.", facts: ["F1"] }],
        },
      ],
    }),
    new Map([["F1", graphql]]),
    context,
    { job: { title: "Analyst", company: "Meta" } },
  )
  expect(removed.map((one) => one.reason)).toEqual([
    "It states Metabase, which the facts it cites do not.",
  ])
})

test("the job's title is exempt only as the job applied for, so a claim to have held it is checked", async () => {
  checkerSays([
    { line: 1, verdict: "no_claim", reason: "It names the job." },
    { line: 2, verdict: "no_claim", reason: "It names the job." },
    { line: 3, verdict: "no_claim", reason: "It names the job." },
    { line: 4, verdict: "no_claim", reason: "It names the job." },
  ])
  const { document, removed } = await checkClaims(
    placed({
      sections: [
        {
          heading: "",
          lines: [
            { text: "I am applying for the Senior Engineer role at Acme.", facts: [] },
            { text: "I would bring this to your Senior Engineer position.", facts: [] },
            { text: "I would bring this to the Senior Engineer role.", facts: [] },
            { text: "I held the Senior Engineer role at Acme.", facts: [] },
          ],
        },
      ],
    }),
    new Map([["F1", graphql]]),
    context,
    { job: { title: "Senior Engineer", company: "Acme" } },
  )
  expect(document.sections[0].lines.map((one) => one.text)).toEqual([
    "I am applying for the Senior Engineer role at Acme.",
    "I would bring this to your Senior Engineer position.",
    "I would bring this to the Senior Engineer role.",
  ])
  expect(removed.map((one) => one.text)).toEqual(["I held the Senior Engineer role at Acme."])
})

test("a label the writer names with a number in it is checked", async () => {
  cutWith(({ fact }) => ({
    summary: [],
    skills: [{ group: "AI (8)", items: ["React"], facts: [fact("Built the booking")] }],
    entries: [],
  }))
  const { removed } = await writeDocument(
    "resume",
    posting,
    context,
    given([], ["Built the booking flow in React"]),
  )
  expect(removed.map((one) => one.reason)).toEqual([
    "It states AI, 8, which the facts it cites do not.",
  ])
})

test("a title two roles share leads to neither, and the lines under it are listed", async () => {
  cutWith(({ fact }) => ({
    summary: [],
    skills: [],
    entries: [
      {
        entry: "Engineer",
        lines: [{ text: "Shipped the payroll app.", facts: [fact("Shipped")] }],
      },
      {
        entry: "Engineer at Northwind",
        lines: [{ text: "Built the booking flow.", facts: [fact("Built the booking")] }],
      },
    ],
  }))
  const { base, close } = given([
    { kind: "role", title: "Engineer", facts: ["Shipped the payroll app"] },
    { kind: "role", title: "Engineer", facts: ["Built the booking flow"] },
  ])
  base[0] = { ...base[0], organisation: "Ledgerly" }
  base[1] = { ...base[1], organisation: "Northwind" }
  const { document, removed } = await writeDocument("resume", posting, context, { base, close })
  const roles = document.sections.find((one) => one.kind === "roles")?.entries ?? []
  expect(roles.map((one) => [one.organisation, one.lines.map((line) => line.text)])).toEqual([
    ["Ledgerly", ["Shipped the payroll app"]],
    ["Northwind", ["Built the booking flow."]],
  ])
  expect(removed).toEqual([
    {
      text: "Shipped the payroll app.",
      reason: `Couldn't tell which entry this line belongs to: it was written under "Engineer".`,
    },
  ])
})
