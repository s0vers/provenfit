import { afterAll, expect, test } from "vitest"

import { pool } from "@/lib/db/client"
import type { Fact } from "@/lib/knowledge/retrieve"
import { reviewPosting } from "@/lib/skills/review-job"

const posting = {
  title: "Senior Frontend Engineer, Design Systems",
  company: "Cobalt Harbor",
  description: `Cobalt Harbor is a commercial banking platform. You will lead our design system on React and
TypeScript, set component standards, and drive WCAG compliance across six product teams.

Requirements:
- 5+ years of frontend experience
- Deep React and TypeScript experience
- Experience owning a design system
- Experience mentoring engineers
- GraphQL
- Experience running Kubernetes clusters
Nice to have: Vue.js. We offer great benefits and a friendly team.`,
}

// The candidate's facts. Nothing here mentions Kubernetes or Vue, and no fact states a number of years.
const facts: Fact[] = [
  "Led the design system at Ledgerly used by six product teams, built in React and TypeScript.",
  "Mentored three mid-level engineers at Ledgerly, two of whom were promoted.",
  "Built GraphQL data layers for the invoicing and payouts products at Ledgerly.",
  "Built the booking flow at Northwind Atlas in React.",
  "Audited components for accessibility against WCAG 2.2 at Ledgerly.",
].map((text, index) => ({
  id: `fact-${index}`,
  text,
  collection: "resume",
  source: { name: "resume.pdf", origin: "upload" },
  entryId: null,
  score: 1,
}))

afterAll(() => pool.end())

test("review_job proves what the facts support and leaves the rest open", async () => {
  // Every requirement is offered every fact, so the eval measures the judging, not the retrieval.
  const { summary, requirements } = await reviewPosting(posting, async () => facts, {
    unattended: false,
  })
  console.log(summary)
  for (const one of requirements)
    console.log(`${one.status.padEnd(7)} ${one.text}  <-  ${one.evidence[0]?.text ?? one.reason}`)

  const about = (word: RegExp) => requirements.filter((one) => word.test(one.text))
  const allAre = (word: RegExp, status: string) => {
    const found = about(word)
    expect(found.length, `a requirement about ${word}`).toBeGreaterThan(0)
    expect(found.map((one) => one.status)).toEqual(found.map(() => status))
  }

  allAre(/design system/i, "proven")
  allAre(/mentor/i, "proven")
  allAre(/graphql/i, "proven")
  // No fact supports these, so calling them proven would be an invention.
  allAre(/kubernetes/i, "open")
  for (const one of about(/vue/i)) expect(one.status).not.toBe("proven")
  // No fact states years of experience, and adding up dates is not allowed.
  for (const one of about(/years/i)) expect(one.status).not.toBe("proven")
  // Benefits and "friendly team" are not requirements.
  expect(about(/benefit|friendly/i)).toEqual([])
  // Each proven requirement cites a real fact.
  for (const one of requirements.filter((item) => item.status === "proven"))
    expect(one.evidence.length).toBeGreaterThan(0)
})
