import { beforeEach, expect, test, vi } from "vitest"

import { query } from "@/lib/db/client"
import { gapOf } from "@/lib/learning/gaps"
import { openQuestions } from "@/lib/learning/questions"

// Every fact gets the same vector: these tests compare what is stored, not what it means.
vi.mock("@/lib/knowledge/embed", () => ({
  dimensions: 768,
  embed: async (texts: string[]) => texts.map(() => new Array<number>(768).fill(0.03)),
}))

const asked = (...rows: [string, number][]) =>
  query(
    `insert into questions (requirement, asked_by) select * from unnest($1::text[], $2::int[])`,
    [rows.map(([requirement]) => requirement), rows.map(([, count]) => count)],
  )

beforeEach(async () => {
  await query("truncate documents, questions, settings cascade")
})

test("a gap question asks about the user in plain words, not in the posting's", async () => {
  await asked(
    ["Project experience using AWS", 3],
    ["Removing unnecessary coding, creating innovation", 2],
    ["Kubernetes", 1],
  )
  expect((await openQuestions(3)).map((one) => one.question)).toEqual([
    "Have you used AWS in a project?",
    "Do you have experience removing unnecessary coding, creating innovation?",
    "Have you worked with Kubernetes?",
  ])
})

test.each([
  [
    "Project experience using Firebase",
    "Have you used Firebase in a project?",
    "Has used Firebase in a project",
  ],
  [
    "Production experience with Kafka",
    "Have you used Kafka in production?",
    "Has used Kafka in production",
  ],
  [
    "Proactively growing and expanding role",
    "Do you have experience proactively growing and expanding role?",
    "Has experience proactively growing and expanding role",
  ],
  [
    "5+ years of experience with React.",
    "Do you have 5+ years of experience with React?",
    "Has 5+ years of experience with React",
  ],
  [
    "3 years in fintech",
    "Do you have 3 years of experience in fintech?",
    "Has 3 years of experience in fintech",
  ],
  [
    "Experience with large teams",
    "Have you worked with large teams?",
    "Has worked with large teams",
  ],
  ["Experience using Figma", "Have you used Figma?", "Has used Figma"],
  [
    "Experience building design systems",
    "Do you have experience building design systems?",
    "Has experience building design systems",
  ],
  ["Ability to mentor engineers", "Can you mentor engineers?", "Can mentor engineers"],
  ["Knowledge of Docker", "Do you have knowledge of Docker?", "Has knowledge of Docker"],
  [
    "Bachelor's degree in Computer Science",
    "Do you have a Bachelor's degree in Computer Science?",
    "Has a Bachelor's degree in Computer Science",
  ],
  ["Spring Boot", "Have you worked with Spring Boot?", "Has worked with Spring Boot"],
  ["Testing", "Do you have experience testing?", "Has experience testing"],
])("%s is asked as %s", (requirement, question, fact) => {
  expect(gapOf(requirement)).toEqual({ kind: "ask", question, fact })
})
