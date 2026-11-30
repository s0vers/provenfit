import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"

import { expect, test } from "vitest"

import { query } from "@/lib/db/client"
import { route } from "@/lib/knowledge/route"

const dir = path.join(import.meta.dirname, "..", "..", ".retrieval")

type Kept = { site: string; text: string; wrong: string[]; needed: string[] }

test("the proofs the user corrected, read into .retrieval and checked against routing", async () => {
  const [{ exists }] = await query<{ exists: boolean }>(
    "select to_regclass('retrieval_cases') is not null as exists",
  )
  const cases = exists
    ? await query<Kept>(
        `select site, text, wrong::text[] as wrong, needed::text[] as needed
         from retrieval_cases order by created_at, id`,
      )
    : []
  const texts = new Map(
    (await query<{ id: string; text: string }>("select id::text, text from chunks")).map((row) => [
      row.id,
      row.text,
    ]),
  )
  let wrongSent = 0
  let needed = 0
  let neededSent = 0
  for (const one of cases) {
    const sent = new Set((await route(one.text, { limit: 4 })).map((fact) => fact.id))
    if (one.wrong.some((id) => sent.has(id))) wrongSent++
    needed += one.needed.length
    neededSent += one.needed.filter((id) => sent.has(id)).length
  }
  const summary = {
    cases: cases.length,
    wrongStillSent: wrongSent,
    neededSent: needed ? `${neededSent} of ${needed}` : "none filled yet",
  }
  mkdirSync(dir, { recursive: true })
  writeFileSync(
    path.join(dir, "cases.json"),
    JSON.stringify(
      {
        summary,
        cases: cases.map((one) => ({
          site: one.site,
          text: one.text,
          wrong: one.wrong.map((id) => texts.get(id) ?? id),
          needed: one.needed.map((id) => texts.get(id) ?? id),
        })),
      },
      null,
      2,
    ),
  )
  console.log(summary)
  expect(summary.cases).toBe(cases.length)
})
