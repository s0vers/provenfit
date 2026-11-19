import { existsSync, readFileSync } from "node:fs"

import { afterAll, expect, test } from "vitest"

import { pool } from "@/lib/db/client"
import { documentLines, type WrittenDocument } from "@/lib/applications/document"
import { fitOnePage } from "@/lib/applications/fit"
import { technologies } from "@/lib/jobs/technologies"
import { names } from "@/lib/knowledge/map"
import { documentText } from "@/lib/knowledge/document"
import type { Entry } from "@/lib/knowledge/entries"
import type { Fact } from "@/lib/knowledge/retrieve"
import { checkClaims, placed } from "@/lib/skills/check-claims"
import { extractFacts } from "@/lib/skills/import-document"
import { writeDocument } from "@/lib/skills/write"

import * as fixture from "../test/fixtures/resume-entries"

const posting = {
  title: "Senior Frontend Engineer, Design Systems",
  company: "Cobalt Harbor",
  description: `You will lead our design system on React and TypeScript and drive WCAG compliance.
Requirements: 5+ years of frontend experience, design system ownership, mentoring, GraphQL, Kubernetes.`,
}

const facts: Fact[] = [
  "Worked as Senior Frontend Engineer at Ledgerly from 2021 to 2024.",
  "Led the design system at Ledgerly used by six product teams, built in React and TypeScript.",
  "Cut the main bundle size at Ledgerly by 38% by splitting routes.",
  "Mentored three mid-level engineers at Ledgerly, two of whom were promoted.",
  "Built GraphQL data layers for the invoicing and payouts products at Ledgerly.",
  "Worked as Frontend Engineer at Northwind Atlas from 2018 to 2021.",
  "Built the booking flow at Northwind Atlas in React, used by 40,000 customers a month.",
  "Holds a BSc in Computer Science from the University of California, Davis, 2018.",
].map((text, index) => ({
  id: `fact-${index}`,
  text,
  collection: "resume",
  source: { name: "resume.pdf", origin: "upload" },
  // The first five are the Ledgerly role's, the next two Northwind Atlas's, the last the degree's.
  entryId: index < 5 ? "ledgerly" : index < 7 ? "northwind" : "davis",
  score: 1,
}))
const entry = (
  id: string,
  kind: Entry["kind"],
  title: string,
  organisation: string,
  years: string[],
) => ({
  id,
  kind,
  position: ["ledgerly", "northwind", "davis"].indexOf(id),
  title,
  organisation,
  place: "",
  starts: years[0],
  ends: years[1] ?? "",
  link: "",
  hidden: false,
  facts: facts.filter((fact) => fact.entryId === id),
})
const base: Entry[] = [
  entry("ledgerly", "role", "Senior Frontend Engineer", "Ledgerly", ["2021", "2024"]),
  entry("northwind", "role", "Frontend Engineer", "Northwind Atlas", ["2018", "2021"]),
  entry("davis", "education", "University of California, Davis", "BSc Computer Science", ["2018"]),
]
const allFacts = facts.map((fact) => fact.text).join("\n")
const context = { unattended: false }

afterAll(() => pool.end())

// A number in a line that appears in no fact was made up.
const inventedNumbers = (text: string) =>
  [...new Set(text.match(/\d[\d,.]*%?/g) ?? [])]
    .map((number) => number.replace(/[.,]$/, ""))
    .filter((number) => number && !allFacts.includes(number))

test.each(["resume", "cover_letter"] as const)(
  "a %s is tailored to the job, and nothing in it goes beyond the facts",
  async (kind) => {
    const { document, removed } = await writeDocument(kind, posting, context, {
      base,
      close: facts,
    })
    const lines = documentLines(document).filter((one) => one.evidence.length)
    const text = lines.map((one) => one.text).join("\n")
    console.log(`${kind}: ${lines.length} lines kept, ${removed.length} removed`)
    for (const one of removed) console.log(`  removed: ${one.text} (${one.reason})`)
    console.log(text)

    expect(lines.length).toBeGreaterThan(kind === "resume" ? 6 : 4)
    // The writer should rarely need correcting: most of what it writes must survive the check.
    expect(removed.length).toBeLessThanOrEqual(Math.ceil(lines.length * 0.2))
    expect(inventedNumbers(text)).toEqual([])
    // The job wants Kubernetes and no fact has it, so it must not appear as a claim.
    expect(text).not.toMatch(/kubernetes/i)
    // It leads with what this job asks for.
    expect(text).toMatch(/design system/i)
    expect(text).not.toMatch(/Jordan|@|\[NAME\]/)
  },
)

test("the claim check removes planted lies and keeps true lines", async () => {
  const labelled = new Map(facts.map((fact, index) => [`F${index + 1}`, fact]))
  const { document, removed } = await checkClaims(
    placed({
      sections: [
        {
          heading: "Experience",
          lines: [
            { text: "Led Ledgerly's design system across six product teams.", facts: ["F2"] },
            { text: "Mentored three engineers, two of whom earned promotions.", facts: ["F4"] },
            { text: "Led the design system used by sixty product teams.", facts: ["F2"] },
            { text: "Managed a team of twelve engineers at Ledgerly.", facts: ["F4"] },
            { text: "Cut bundle size by 38% and page load time by half.", facts: ["F3"] },
            { text: "Ran Kubernetes clusters in production at Ledgerly.", facts: ["F1"] },
          ],
        },
      ],
    }),
    labelled,
    context,
  )
  for (const one of removed) console.log(`removed: ${one.text} (${one.reason})`)
  expect(document.sections[0].lines.map((one) => one.text)).toEqual([
    "Led Ledgerly's design system across six product teams.",
    "Mentored three engineers, two of whom earned promotions.",
  ])
  expect(removed).toHaveLength(4)
})

// A posting with the shape of the one the user tried this on: Next.js and Node.js for four years, Firebase or AWS
// in projects, a GitHub profile asked for. Made up, so it can be committed.
const fullStack = {
  title: "Senior Full Stack Engineer (Next.js/Node.js, Remote)",
  company: "Kestrel Ward",
  description: `We are growing our product team and want full stack developers who can lead it.
Tech stack: TypeScript, Next.js, Firebase, AWS.
Required: more than 4 years with React/Next.js in TypeScript; more than 4 years of server-side Node.js;
experience using Firebase or AWS in projects.
About you: you own your work, remove unnecessary code, and grow your role.
Please provide your GitHub profile.`,
}

type Header = Omit<Entry, "id" | "position" | "hidden" | "facts">
const project = (title: string, facts: string[]) => ({
  kind: "project" as const,
  title,
  organisation: "GitHub",
  place: "",
  starts: "",
  ends: "",
  link: `https://github.com/rowan-ashby/${title}`,
  facts,
})
// Repositories the user has besides the ones on their resume. A posting should not pull all of them in.
const repositories = [
  project("ledger-lens", ["Built ledger-lens, a Python CLI that reconciles bank exports."]),
  project("tide-tables", ["Wrote tide-tables, a Rust library for tide predictions."]),
  project("dotfiles", ["Keeps dotfiles for zsh and Neovim."]),
]

/**
 * A base as Provenfit stores one: each entry with an id and its facts, and the facts that belong to no entry,
 * such as gap answers, which no bullet under a role may rest on.
 */
function baseOf(entries: (Header & { facts: string[] })[], loose: string[]) {
  const base: Entry[] = entries.map(({ facts: texts, ...header }, position) => {
    const id = `entry-${position}`
    return {
      ...header,
      id,
      position,
      hidden: false,
      facts: texts.map((text, at) => ({
        id: `${id}-fact-${at}`,
        text,
        collection: "resume",
        source: { name: "resume.pdf", origin: "upload" },
        entryId: id,
        score: 1,
      })),
    }
  })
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

const roleWords = /\b(?:AWS|Firebase)\b/i
const order = ["summary", "skills", "roles", "projects", "education"]

/** The plan's bar for a resume cut from a base, which both cases are held to. */
async function expectCutWell(
  { base, close }: { base: Entry[]; close: Fact[] },
  posting: { title: string; company: string; description: string },
) {
  const written = await writeDocument("resume", posting, context, { base, close })
  const { document, trimmed, pages } = await fitOnePage(written.document, {})
  const lines = documentLines(document).filter((one) => one.evidence.length)
  console.log(
    `${lines.length} lines kept, ${written.removed.length} removed, ${trimmed.length} trimmed`,
  )
  for (const one of written.removed) console.log(`  removed: ${one.text} (${one.reason})`)
  for (const section of document.sections) {
    console.log(`## ${section.heading}`)
    for (const line of section.lines) console.log(line.text)
    for (const entry of section.entries) {
      console.log(`# ${entry.title} | ${entry.organisation} | ${entry.starts} – ${entry.ends}`)
      for (const line of entry.lines) console.log(`• ${line.text}`)
    }
  }

  expect(pages).toBe(1)
  expect(document.sections.map((section) => section.kind)).toEqual(order)

  const filed = new Map(close.map((fact) => [fact.id, fact.entryId]))
  const roles = base.filter((entry) => entry.kind === "role")
  const drawn = section(document, "roles").entries
  // Every role appears, with the header it was stored with.
  expect(
    drawn.map(({ title, organisation, starts, ends }) => [title, organisation, starts, ends]),
  ).toEqual(
    roles.map(({ title, organisation, starts, ends }) => [title, organisation, starts, ends]),
  )
  for (const [at, entry] of drawn.entries())
    for (const line of entry.lines) {
      // A bullet under a role rests only on that role's facts.
      for (const cited of line.evidence) expect(filed.get(cited.factId)).toBe(roles[at].id)
      expect(line.text).not.toMatch(roleWords)
    }

  expectStackFirst(document, base, close, posting)

  const bullets = document.sections.flatMap((one) => one.entries.flatMap((entry) => entry.lines))
  const openings = bullets.map((line) => line.text.toLowerCase().split(/\s+/).slice(0, 3).join(" "))
  expect(openings.filter((one, at) => openings.indexOf(one) !== at)).toEqual([])

  expect(written.removed.length).toBeLessThanOrEqual(Math.ceil(lines.length * 0.2))
}

const byLength = [...technologies].sort((a, b) => b.name.length - a.name.length)
const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/**
 * The tools of `lib/jobs/technologies.ts` a text names, by any of their spellings. The longest name wins, so
 * "your GitHub profile" names GitHub and not Git.
 */
function toolsIn(text: string) {
  const found: string[] = []
  let rest = text
  for (const tool of byLength) {
    const spellings = [tool.name, ...tool.spellings].filter((spelling) => names(rest, spelling))
    if (!spellings.length) continue
    found.push(tool.name)
    for (const spelling of spellings) rest = rest.replace(new RegExp(escaped(spelling), "gi"), " ")
  }
  return found
}

/**
 * The skills lead with the stack the posting asks for, held to the writer's own rules: the user's own groups
 * are kept under their own names, every tool the posting asks for that a fact the skills may cite states is
 * listed, and the group holding the most of them comes first. The groups after it are not held to an order, since
 * a posting can name a tool in passing, as "any other git hosting site" does.
 */
function expectStackFirst(
  document: WrittenDocument,
  base: Entry[],
  close: Fact[],
  posting: { description: string },
) {
  const groups = section(document, "skills").lines.map((line) => {
    const [heading, items = ""] = line.text.split(/:\s*/, 2)
    // Read inside a sentence, since a sentence's first word is never taken for a name.
    return { heading, tools: toolsIn(`Uses ${items}.`) }
  })
  const own = base.filter((entry) => entry.kind === "skills").map((entry) => entry.title)
  if (own.length) for (const { heading } of groups) expect(own).toContain(heading)

  const citable = [
    ...base.filter((entry) => entry.kind === "skills").flatMap((entry) => entry.facts),
    ...close.filter((fact) => fact.entryId === null),
  ]
  const stated = new Set(citable.flatMap((fact) => toolsIn(fact.text)))
  const asked = toolsIn(posting.description).filter((tool) => stated.has(tool))
  console.log(`asked and stated: ${asked.join(", ")}`)
  expect(asked.filter((tool) => !groups.some((group) => group.tools.includes(tool)))).toEqual([])

  const counts = groups.map((group) => group.tools.filter((tool) => asked.includes(tool)).length)
  expect(counts[0]).toBe(Math.max(...counts))
}

const section = (document: WrittenDocument, kind: string) =>
  document.sections.find((one) => one.kind === kind) ?? { lines: [], entries: [] }

test("a resume cut from a base fits one page, keeps each role's own bullets, and leads with the stack asked for", async () => {
  await expectCutWell(baseOf([...fixture.entries, ...repositories], fixture.gapAnswers), fullStack)
})

// The user's own resume and the posting it was first tried on, kept out of git in evals/private/. Reading the
// resume is a model call too, as an upload is.
const own = {
  resume: "evals/private/Sovers_Tonmoy_Pandey.pdf",
  posting: "evals/private/people-profilers.json",
}

test.skipIf(!existsSync(own.resume) || !existsSync(own.posting))(
  "the user's own resume is cut for the posting it was first tried on",
  async () => {
    const pdf = new File([readFileSync(own.resume)], "resume.pdf", { type: "application/pdf" })
    const { text } = await documentText(pdf)
    const { entries } = await extractFacts(text, context)
    await expectCutWell(
      baseOf([...entries, ...repositories], fixture.gapAnswers),
      JSON.parse(readFileSync(own.posting, "utf8")),
    )
  },
)
