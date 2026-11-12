import { readFileSync } from "node:fs"

import { afterAll, expect, test } from "vitest"

import { pool } from "@/lib/db/client"
import { extractFacts } from "@/lib/skills/import-document"

const resume = readFileSync("test/fixtures/resume.txt", "utf8")

// Each of these is stated in the resume, so some fact must carry it.
const stated = [
  "Ledgerly",
  "design system",
  "six product teams",
  "38%",
  "Mentored",
  "GraphQL",
  "Northwind Atlas",
  "40,000",
  "Playwright",
  "12 release blockers",
  "University of California",
  "WCAG",
]
const contact = ["jordan.rivera@example.com", "555-0134", "github.com/jordanrivera", "Jordan"]

afterAll(() => pool.end())

test("import_document keeps what the resume states, invents no numbers, and leaves contact details out", async () => {
  const { collection, facts } = await extractFacts(resume, { unattended: false })
  const all = facts.join("\n")

  const kept = stated.filter((item) => all.toLowerCase().includes(item.toLowerCase()))
  // A number in a fact that is nowhere in the resume was made up.
  const invented = [...new Set(all.match(/\d[\d,.]*%?/g) ?? [])].filter(
    (number) => !resume.includes(number.replace(/[.,]$/, "")),
  )
  const leaked = contact.filter((item) => all.includes(item))

  console.log(
    [
      `facts: ${facts.length}`,
      `stated items kept: ${kept.length} of ${stated.length}`,
      `missing: ${stated.filter((item) => !kept.includes(item)).join(", ") || "none"}`,
      `invented numbers: ${invented.join(", ") || "none"}`,
      `contact details in facts: ${leaked.join(", ") || "none"}`,
    ].join("\n"),
  )

  expect(collection).toBe("resume")
  expect(kept.length / stated.length).toBeGreaterThanOrEqual(0.9)
  expect(invented).toEqual([])
  expect(leaked).toEqual([])
})
