import { afterAll, expect, test } from "vitest"

import { pool } from "@/lib/db/client"
import { mentions } from "@/lib/jobs/terms"
import { readKeywords } from "@/lib/skills/ats-check"

const posting = {
  title: "Senior Frontend Engineer, Design Systems",
  company: "Cobalt Harbor",
  description: `Cobalt Harbor is a commercial banking platform with a friendly, collaborative team.
You will lead our design system on React and TypeScript and drive WCAG compliance across six product teams.

Requirements: 5+ years of frontend experience, GraphQL, Playwright for end-to-end tests, and experience running
Kubernetes. Strong communication skills. Nice to have: Vue.js and Figma.`,
}

afterAll(() => pool.end())

test("ats_check reads the terms an ATS would match, in the posting's words, and no soft traits", async () => {
  const terms = await readKeywords(posting, { unattended: false })
  console.log(terms.join(", "))
  const all = terms.join("\n")

  for (const expected of ["React", "TypeScript", "GraphQL", "Playwright", "Kubernetes", "WCAG"])
    expect(mentions(all, expected), expected).toBe(true)
  expect(mentions(all, "design system")).toBe(true)
  expect(all).not.toMatch(/communication|friendly|collaborative|banking/i)
  expect(terms.length).toBeLessThanOrEqual(15)
  // Every term must be findable in the posting itself, or a resume could never match it.
  for (const term of terms)
    expect(mentions(posting.description + posting.title, term), term).toBe(true)
})
