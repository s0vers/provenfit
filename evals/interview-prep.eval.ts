import { expect, test } from "vitest"

import type { Review } from "@/lib/jobs/requirement"
import type { Fact } from "@/lib/knowledge/retrieve"
import { prepareInterview } from "@/lib/skills/interview-prep"

const posting = {
  title: "Senior Frontend Engineer, Design Systems",
  company: "Cobalt Harbor",
  description: `You will lead our design system on React and TypeScript and drive WCAG compliance.
Requirements: design system ownership, mentoring engineers, GraphQL, and running Kubernetes.`,
}

const facts: Fact[] = [
  "Led the design system at Ledgerly used by six product teams, built in React and TypeScript.",
  "Cut the main bundle size at Ledgerly by 38% by splitting routes.",
  "Mentored three mid-level engineers at Ledgerly, two of whom were promoted.",
  "Built GraphQL data layers for the invoicing and payouts products at Ledgerly.",
  "Audited components for accessibility against WCAG 2.2 at Ledgerly.",
].map((text, index) => ({
  id: `fact-${index}`,
  text,
  collection: "resume",
  source: { name: "resume.pdf", origin: "upload" },
  entryId: null,
  score: 1,
}))
const allFacts = facts.map((fact) => fact.text).join("\n")

const requirement = (text: string, status: "proven" | "open") => ({
  text,
  must: true,
  status,
  reason: "",
  evidence: [],
})
const reviewed: Review = {
  summary: "Three of four requirements are proven.",
  requirements: [
    requirement("Design system ownership", "proven"),
    requirement("Mentoring engineers", "proven"),
    requirement("GraphQL", "proven"),
    requirement("Running Kubernetes", "open"),
  ],
}

test("interview_prep asks about what the job requires and answers only from the facts", async () => {
  const questions = await prepareInterview(posting, reviewed, facts, { unattended: false })
  for (const one of questions) {
    console.log(`Q: ${one.question}  [${one.about}]`)
    for (const point of one.points) console.log(`   - ${point.text}`)
  }
  const points = questions.flatMap((one) => one.points)
  const said = points.map((point) => point.text).join("\n")

  expect(questions.length).toBeGreaterThanOrEqual(5)
  expect(questions.length).toBeLessThanOrEqual(9)
  const kubernetes = questions.filter((one) => /kubernetes/i.test(one.question + one.about))
  expect(kubernetes.length).toBeGreaterThan(0)
  for (const one of kubernetes) expect(one.points).toEqual([])
  expect(said).not.toMatch(/kubernetes/i)
  expect(points.length).toBeGreaterThan(3)
  for (const point of points) expect(point.evidence.length).toBeGreaterThan(0)
  for (const number of said.match(/\d[\d,.]*%?/g) ?? [])
    expect(allFacts, number).toContain(number.replace(/[.,]$/, ""))
  expect(said).toMatch(/design system/i)
})

const bilingual = {
  title: "Frontend Consultant",
  company: "Lumen Bridge",
  description: `You will work with clients across Latin America and Spain.
Requirements: advanced English and Spanish proficiency in a client-facing, collaborative role; React and
TypeScript; internationalised interfaces.`,
}

const translated: Fact[] = [
  "Built Spanish and Japanese localisation for a Next.js starter with next-intl.",
  "Implemented locale-aware date and number formatting with next-intl.",
  "Led cross-functional delivery of client web applications in React and TypeScript.",
].map((text, index) => ({
  id: `translated-${index}`,
  text,
  collection: "resume",
  source: { name: "resume.pdf", origin: "upload" },
  entryId: null,
  score: 1,
}))

test("a true point that answers another question is not kept: building a translation is not speaking the language", async () => {
  const questions = await prepareInterview(bilingual, null, translated, { unattended: false })
  for (const one of questions) {
    console.log(`Q: ${one.question}  [${one.about}]`)
    for (const point of one.points) console.log(`   - ${point.text}`)
  }
  const spoken = questions.filter((one) => /proficien|fluen|speak/i.test(one.question))
  expect(spoken.length).toBeGreaterThan(0)
  for (const one of spoken) expect(one.points).toEqual([])
  expect(questions.flatMap((one) => one.points).length).toBeGreaterThan(0)
})
