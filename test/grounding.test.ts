import { expect, test } from "vitest"

import { stated, ungrounded } from "@/lib/ai/grounding"

const resume = `Jordan Rivera
Senior Frontend Engineer, Ledgerly, 03/2021 - 06/2024
Led the design system used by six product teams. Built with React, TypeScript and Node.js.
Cut bundle size by 40% and mentored 3 engineers. Served 10,000 users.
B.Sc. Computer Science, Oakland University, Sept 2016.`

test("a statement that only rewords its source has nothing ungrounded", () => {
  const faithful = [
    "Led the design system at Ledgerly, used by 6 product teams.",
    "Worked at Ledgerly as a Senior Frontend Engineer from March 2021 to June 2024.",
    "Built with ReactJS, TypeScript and NodeJS.",
    "Cut bundle size by 40 percent and mentored three engineers.",
    "Served 10k users.",
    "Studied Computer Science at Oakland University, graduating in September 2016.",
    "Can be reached at [EMAIL].",
  ]
  for (const statement of faithful) expect(ungrounded(statement, [resume]), statement).toEqual([])
})

test("an added number, tool or employer is named", () => {
  expect(ungrounded("Cut bundle size by 60% at Ledgerly.", [resume])).toEqual(["60"])
  expect(ungrounded("Built with React, GraphQL and Kubernetes.", [resume])).toEqual([
    "GraphQL",
    "Kubernetes",
  ])
  expect(ungrounded("Led the design system at Stripe for 5 years.", [resume])).toEqual([
    "Stripe",
    "5",
  ])
  expect(ungrounded("Worked at Ledgerly from 2019 to 2024.", [resume])).toEqual(["2019"])
})

test("a detail found in any of the sources counts, and the first word of a sentence is not a name", () => {
  expect(ungrounded("Applying to Quillstack with React experience.", [resume])).toEqual([
    "Quillstack",
  ])
  expect(
    ungrounded("Applying to Quillstack with React experience.", [resume, "Quillstack"]),
  ).toEqual([])
  expect(ungrounded("Mentored engineers. Shipped the design system.", [resume])).toEqual([])
})

test("a short field is stated when the source holds it as written", () => {
  const posting = "Senior  Frontend Engineer (m/f/d)\nQuillstack · Remote, EU"
  expect(stated("senior frontend engineer", posting)).toBe(true)
  expect(stated("Quillstack", posting)).toBe(true)
  expect(stated("Lumen Ledger", posting)).toBe(false)
  expect(stated("", posting)).toBe(false)
})
