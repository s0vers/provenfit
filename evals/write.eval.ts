import { afterAll, expect, test } from "vitest"

import { pool } from "@/lib/db/client"
import { documentLines } from "@/lib/applications/document"
import type { Entry } from "@/lib/knowledge/entries"
import type { Fact } from "@/lib/knowledge/retrieve"
import { checkClaims, placed } from "@/lib/skills/check-claims"
import { writeDocument } from "@/lib/skills/write"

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
