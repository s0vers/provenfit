import { readFileSync } from "node:fs"

import { expect, test } from "vitest"

import { factsBacking } from "@/lib/skills/ats-check"

type Label = { jobId: string; term: string; supported: boolean }

const labels: Label[] = JSON.parse(readFileSync("evals/private/ats-labels.json", "utf8"))

test("the ATS check says a missing term is in the facts when the user's background supports it", async () => {
  const backed = await factsBacking()
  const said = await Promise.all(
    labels.map(async (label) => ({ ...label, said: await backed(label.term) })),
  )
  const right = said.filter((one) => one.said && one.supported).length
  const wrong = said.filter((one) => one.said && !one.supported)
  const missed = said.filter((one) => !one.said && one.supported)
  const precision = right / (right + wrong.length)
  const recall = right / (right + missed.length)
  console.table({
    terms: labels.length,
    supported: right + missed.length,
    right,
    precision,
    recall,
  })
  console.log("Said but not supported:", wrong.map((one) => one.term).join(", "))
  console.log("Supported but not said:", missed.map((one) => one.term).join(", "))
  expect(precision).toBeGreaterThan(0.9)
  expect(recall).toBeGreaterThan(0.85)
})
