import { MockLanguageModelV4 } from "ai/test"
import { writeFileSync } from "node:fs"

import { extractText, getMeta } from "unpdf"
import { beforeEach, expect, test, vi } from "vitest"

import { GET } from "@/app/api/documents/route"
import { reasonFor } from "@/lib/ai/check"
import * as provider from "@/lib/ai/provider"
import { documentFileName, pdfPath, writtenDocument } from "@/lib/applications/document"
import { renderPdf } from "@/lib/applications/pdf"
import { query } from "@/lib/db/client"
import * as http from "@/lib/jobs/http"
import { documentText, withLinks } from "@/lib/knowledge/document"
import { ingest } from "@/lib/knowledge/ingest"
import { refreshMap } from "@/lib/knowledge/map"
import { setSetting } from "@/lib/settings"
import { runSkill } from "@/lib/skills"
import { ownLinks } from "@/lib/skills/import-document"
import { mentions } from "@/lib/jobs/terms"
import { callTool } from "@/lib/tools"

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

function answerWith(...values: unknown[]) {
  const model = new MockLanguageModelV4({ doGenerate: values.map(says) })
  vi.spyOn(provider, "modelFor").mockResolvedValue({ model, id: "claude-sonnet-5-5" })
}

const written = {
  summary: [{ text: "Led the React design system at Ledgerly.", facts: ["F1", "F2"] }],
  skills: [],
  entries: [],
}
const supported = { verdicts: [{ line: 1, verdict: "supported", reason: "Stated." }] }

const context = { unattended: false }
let jobId: string
const pdf = (kind: "resume" | "cv" | "cover_letter") =>
  GET(new Request(`http://localhost${pdfPath(jobId, kind)}`))

beforeEach(async () => {
  vi.restoreAllMocks()
  await query("truncate searches, jobs, documents, settings, model_calls cascade")
  await ingest({
    collection: "resume",
    origin: "upload",
    name: "resume.pdf",
    content: "resume",
    facts: ["Led the React design system at Ledgerly", "Built GraphQL data layers at Ledgerly"],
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
          description: "React, GraphQL and Kubernetes.",
        },
      ],
    } as never
  })
  await runSkill("find_jobs", { search: "Frontend", titles: ["Frontend Engineer"] }, context)
  ;[{ id: jobId }] = await query<{ id: string }>("select id from jobs")
})

test("a CV is written and stored beside the resume, each with its own claim check", async () => {
  answerWith(written, supported, written, supported)
  await runSkill("build_resume", { jobId }, context)
  const cv = await runSkill("build_cv", { jobId }, context)

  expect(cv).toMatchObject({ kind: "build_cv", jobId, removed: [] })
  const [stored] = await query<{ resume: boolean; cv: boolean; checks: string[] }>(
    `select resume is not null as resume, cv is not null as cv,
            array(select jsonb_object_keys(claim_check) order by 1) as checks from applications`,
  )
  expect(stored).toEqual({ resume: true, cv: true, checks: ["cv", "resume"] })
  const names = await query<{ name: string }>("select distinct name from model_calls order by 1")
  expect(names.map((row) => row.name)).toEqual(["build-cv", "build-resume", "check-claims"])
})

test("a term is matched the way an ATS would: whole words, any case, plural or not", () => {
  expect(mentions("Led the React design system.", "design systems")).toBe(false)
  expect(mentions("Owned two design systems.", "Design System")).toBe(true)
  expect(mentions("Built with React.js and Node.js", "react")).toBe(true)
  expect(mentions("Built with Next.js and Node.js.", "NextJS")).toBe(true)
  expect(mentions("Built services in NestJS.", "Nest.js")).toBe(true)
  expect(mentions("Wrote C++ and C#.", "C#")).toBe(true)
  expect(mentions("Reactive programming", "React")).toBe(false)
  expect(mentions("Used Java daily", "JavaScript")).toBe(false)
})

test("the ATS check finds a posting's terms in the resume and says which missing ones a fact backs", async () => {
  answerWith(written, supported, { keywords: ["React", "GraphQL", "Kubernetes", "react"] })
  await runSkill("build_resume", { jobId }, context)

  const result = await runSkill("ats_check", { jobId }, context)

  expect(result).toMatchObject({ kind: "ats_check", document: "resume", found: 1, total: 3 })
  expect(result.kind === "ats_check" && result.keywords).toEqual([
    { term: "React", found: true, inFacts: false },
    { term: "GraphQL", found: false, inFacts: true },
    { term: "Kubernetes", found: false, inFacts: false },
  ])
  const [{ stored }] = await query<{ stored: number }>(
    "select (ats_result->'resume'->>'found')::int as stored from applications",
  )
  expect(stored).toBe(1)
})

test("a fact that names a missing term by another spelling backs it, but the resume's own spelling is not a match", async () => {
  await ingest({
    collection: "resume",
    origin: "upload",
    name: "notes.txt",
    content: "notes",
    facts: ["Tuned Postgres queries for the Ledgerly ledger"],
  })
  await refreshMap()
  answerWith(
    { ...written, summary: [{ text: "Tuned Postgres queries at Ledgerly.", facts: ["F1"] }] },
    supported,
    { keywords: ["PostgreSQL", "React Native"] },
  )
  await runSkill("build_resume", { jobId }, context)

  const result = await runSkill("ats_check", { jobId }, context)

  expect(result.kind === "ats_check" && result.keywords).toEqual([
    { term: "PostgreSQL", found: false, inFacts: true },
    { term: "React Native", found: false, inFacts: false },
  ])
})

test("a document's header lists only the links on the resume, as a resume writes them", async () => {
  await setSetting("contact", {
    name: "Jordan Rivera",
    links: [
      { url: "https://www.you.dev/", kind: "site", onResume: true },
      { url: "github.com/jordan-hidden", kind: "github", onResume: false },
    ],
  })
  answerWith(written, supported)
  await runSkill("build_resume", { jobId }, context)

  const bytes = new Uint8Array(await (await pdf("resume")).arrayBuffer())
  const { text } = await extractText(bytes, { mergePages: true })
  expect(text).toContain("you.dev")
  expect(text).not.toContain("www.you.dev")
  expect(text).not.toContain("jordan-hidden")
})

test("the ATS check refuses a document that has not been written, in its own words", async () => {
  const refused = await runSkill("ats_check", { jobId }, context).catch((error) => error)
  expect(reasonFor(refused)).toBe("No resume has been written for that posting yet.")
  const gone = await runSkill("ats_check", { jobId: crypto.randomUUID() }, context).catch(
    (error) => error,
  )
  expect(reasonFor(gone)).toBe("That posting is not stored.")
})

test("a written document is served as a PDF, and one that is not written is not found", async () => {
  await setSetting("contact", { name: "Jordan Rivera", email: "jordan@example.com" })
  answerWith(written, supported)
  await runSkill("build_resume", { jobId }, context)

  const response = await pdf("resume")
  expect(response.status).toBe(200)
  expect(response.headers.get("Content-Type")).toBe("application/pdf")
  expect(response.headers.get("Content-Disposition")).toBe(
    `inline; filename="Resume - Frontend Engineer at Quillstack.pdf"; filename*=UTF-8''${encodeURIComponent("Resume - Frontend Engineer at Quillstack.pdf")}`,
  )
  const bytes = Buffer.from(await response.arrayBuffer())
  expect(bytes.subarray(0, 5).toString()).toBe("%PDF-")
  expect(bytes.length).toBeGreaterThan(1000)

  expect((await pdf("cover_letter")).status).toBe(404)
  const old = await GET(
    new Request(`http://localhost/api/documents?search=Backend&jobId=${jobId}&kind=resume`),
  )
  expect(old.status).toBe(200)
  expect((await GET(new Request("http://localhost/api/documents?kind=passwords"))).status).toBe(400)

  expect(await callTool("make_pdf", { jobId, kind: "resume" })).toEqual({
    path: pdfPath(jobId, "resume"),
  })
  await expect(callTool("make_pdf", { jobId, kind: "cv" })).rejects.toThrow(
    "No cv has been written",
  )
})

test("the links behind a PDF's words are read with its text, and the user's own are offered", async () => {
  const { Document, Link, Page, Text, renderToBuffer } = await import("@react-pdf/renderer")
  const { createElement: h } = await import("react")
  const pdf = await renderToBuffer(
    h(
      Document,
      null,
      h(
        Page,
        null,
        h(Text, null, "Jordan Rivera"),
        h(Link, { src: "https://github.com/you" }, "GitHub"),
        h(Link, { src: "mailto:jordan@example.com" }, "Email"),
        h(Link, { src: "tel:+14155550134" }, "Phone"),
      ),
    ),
  )
  const read = await documentText(new File([new Uint8Array(pdf)], "resume.pdf"))
  expect(read.text).toContain("GitHub")
  expect(read.links).toEqual(["https://github.com/you"])
  expect(ownLinks(withLinks(read), {})).toEqual(["https://github.com/you"])
  expect(
    ownLinks("Built github.com/acme/ledger and github.com/you/quill-ui with github.com/you", {}),
  ).toEqual(["github.com/you"])
})

const sampleResume = () => {
  const cite = (text: string) => ({
    text,
    evidence: [{ factId: text, text, source: { name: "resume.pdf", origin: "upload" } }],
  })
  const of = (kind: string) => fixture.entries.filter((entry) => entry.kind === kind)
  const entry = ({ facts, ...header }: (typeof fixture.entries)[number]) => ({
    ...header,
    lines: facts.filter((fact) => !fact.startsWith("Worked as")).map(cite),
  })
  return writtenDocument.parse({
    sections: [
      { heading: "Summary", kind: "summary", lines: of("summary")[0].facts.map(cite) },
      {
        heading: "Technical Skills",
        kind: "skills",
        lines: of("skills").map((one) => cite(one.facts[0])),
      },
      { heading: "Experience", kind: "roles", entries: of("role").map(entry) },
      { heading: "Projects", kind: "projects", entries: of("project").map(entry) },
      {
        heading: "Education",
        kind: "education",
        entries: of("education").map((one) => ({ ...entry(one), lines: [] })),
      },
    ],
  })
}

test("a resume is drawn in the template: sections in order, links written out, bullets, dates beside the title", async () => {
  const pdf = await renderPdf("resume", sampleResume(), {
    name: fixture.name,
    title: fixture.title,
    email: "rowan.ashby@example.com",
    phone: "+351-912-345-678",
    links: [
      { url: fixture.links[0], kind: "linkedin", onResume: true },
      { url: fixture.links[1], kind: "github", onResume: true },
    ],
  })
  const read = await extractText(new Uint8Array(pdf), { mergePages: false })
  const text = read.text.join("\n")
  if (process.env.SAMPLE_PDF) writeFileSync(process.env.SAMPLE_PDF, pdf)

  expect(read.text.at(-1)).not.toMatch(/EDUCATION$/)
  const order = ["SUMMARY", "TECHNICAL SKILLS", "EXPERIENCE", "PROJECTS", "EDUCATION"].map(
    (heading) => text.indexOf(heading),
  )
  expect(order.every((at, index) => at >= 0 && (index === 0 || at > order[index - 1]))).toBe(true)
  expect(text).toContain("linkedin.com/in/rowan-ashby | github.com/rowan-ashby")
  expect(text).toContain("Team Lead / Software Engineer January 2026 – Present")
  expect(text).toContain("Full-Stack Developer October 2023 – December 2025")
  expect(text).toContain("Brightline Labs Porto, Portugal")
  expect(text).toContain(
    "Parish Inbox | Next.js, TypeScript, Node.js, Redis, PostgreSQL, MongoDB April 2024 – Present",
  )
  expect(text.match(/•/g)?.length).toBe(12)
  expect(text).toContain("Languages & Frontend: TypeScript")
  const { info } = await getMeta(new Uint8Array(pdf))
  expect(info.Creator).toContain("Jake's Resume")
})

test("a document's file name ends with its job, and is safe on every system", () => {
  expect(documentFileName("resume", "Software Engineer", "Vaero")).toBe(
    "Resume - Software Engineer at Vaero.pdf",
  )
  expect(documentFileName("cover_letter", "Full Stack Developer", "Vaero")).toBe(
    "Cover letter - Full Stack Developer at Vaero.pdf",
  )
  expect(documentFileName("resume", "Software Engineer", "")).toBe("Resume - Software Engineer.pdf")
  expect(documentFileName("cv", "", "")).toBe("CV.pdf")
  expect(documentFileName("cv", 'Dev/Ops: Lead? <Remote> "now"', "Acme | Co.  ")).toBe(
    "CV - Dev Ops Lead Remote now at Acme Co.pdf",
  )
  expect(documentFileName("resume", "Ingénieur	Logiciel", "Zoë")).toBe(
    "Resume - Ingénieur Logiciel at Zoë.pdf",
  )
  const bytes = (name: string) => new TextEncoder().encode(name).length
  const long = documentFileName("resume", "x".repeat(300), "Vaero")
  expect(long.endsWith(" at Vaero.pdf")).toBe(true)
  expect(bytes(long)).toBeLessThanOrEqual(255)
  const emoji = documentFileName("resume", `Rocket ${"\u{1F680}".repeat(120)}`, "Zoë Labs")
  expect(emoji.endsWith(" at Zoë Labs.pdf")).toBe(true)
  expect(bytes(emoji)).toBeLessThanOrEqual(255)
  expect(() => encodeURIComponent(emoji)).not.toThrow()
  expect(documentFileName("cv", "Engineer‮evil⁦", "Acme‏")).toBe("CV - Engineerevil at Acme.pdf")
  expect(documentFileName("resume", "", "Vaero")).toBe("Resume - Vaero.pdf")
  expect(documentFileName("resume", "  ", "")).toBe("Resume.pdf")
})
