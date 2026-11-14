import { readFileSync } from "node:fs"
import path from "node:path"

import { afterAll, beforeAll, expect, test } from "vitest"

import { ungrounded } from "@/lib/ai/grounding"
import { pool, query } from "@/lib/db/client"
import { migrate } from "@/lib/db/migrate"
import { refreshMap } from "@/lib/knowledge/map"
import { route } from "@/lib/knowledge/route"

/**
 * Shows that `route` sends the facts #85's fill configuration sent, id for id, so the chat tokens #85 measured
 * for it are the figure for what ships, with no new spend. Reads the prototype's git-ignored files, which hold
 * the user's data, from PROTOTYPE_DIR, and prints only counts and ids.
 */

const copy = "provenfit_prototype_86"
const prototypeDir = process.env.PROTOTYPE_DIR ?? ""
const read = <T>(file: string): T =>
  JSON.parse(readFileSync(path.join(prototypeDir, file), "utf8")) as T

type Script = { id: string; turns: { user: string }[] }
type Posting = { id: string; title: string; company: string; description: string }
type EvalSet = {
  scripts: Script[]
  requirementLists: { jobId: string; requirements: { text: string }[] }[]
}
type Run = {
  chat: { key: string; upFront: string[] }[]
  reviews: { jobId: string; offered: string[][] }[]
  resumes: { jobId: string; offered: string[] }[]
}

beforeAll(async () => {
  const name = new URL(process.env.DATABASE_URL!).pathname.slice(1)
  if (name !== copy) throw new Error(`The token check runs only against ${copy}, not "${name}"`)
  if (!prototypeDir) throw new Error("Set PROTOTYPE_DIR to the prototype's .prototype folder")
  await migrate({ pool })
  await refreshMap()
})

afterAll(() => pool.end())

/** The ids where two lists differ, and the characters of fact text the shipped list adds less those it drops. */
async function difference(shipped: string[], measured: string[]) {
  const added = shipped.filter((id) => !measured.includes(id))
  const dropped = measured.filter((id) => !shipped.includes(id))
  const [row] = await query<{ chars: number }>(
    `select (coalesce(sum(length(text)) filter (where id = any($1)), 0)
           - coalesce(sum(length(text)) filter (where id = any($2)), 0))::int as chars
     from chunks where id = any($1) or id = any($2)`,
    [added, dropped],
  )
  return { added, dropped, chars: row.chars, sameSet: !added.length && !dropped.length }
}

test("route sends the facts the stored fill runs sent", async () => {
  const set = read<EvalSet>("eval-set.json")
  const postings = new Map(read<Posting[]>("inputs/postings.json").map((one) => [one.id, one]))
  const runs = [1, 2, 3].map((run) => read<Run>(`results/online/fill-6-4-40-${run}.json`))
  const found: { part: string; key: string; same: boolean; chars: number }[] = []
  const compare = async (part: string, key: string, shipped: string[], measured: string[][]) => {
    for (const one of measured) {
      const diff = await difference(shipped, one)
      const same = shipped.join() === one.join()
      found.push({ part, key, same, chars: diff.chars })
      if (!same)
        console.log(
          `${part} ${key}: ${diff.sameSet ? "same facts, other order" : `+${diff.added.length} -${diff.dropped.length} facts, ${diff.chars} chars`}`,
        )
    }
  }

  for (const script of set.scripts)
    for (const [at, turn] of script.turns.entries()) {
      const key = `${script.id}/${at + 1}`
      const shipped = (await route(turn.user, { limit: 6 })).map((fact) => fact.id)
      const measured = runs.flatMap((run) => run.chat.filter((one) => one.key === key))
      await compare(
        "chat",
        key,
        shipped,
        measured.map((one) => one.upFront),
      )
    }

  for (const list of set.requirementLists) {
    const posting = postings.get(list.jobId)!
    const header = `${posting.title} at ${posting.company}`
    const asked = list.requirements.filter(
      (one) => !ungrounded(one.text, [header, posting.description]).length,
    )
    for (const [at, requirement] of asked.entries()) {
      const shipped = (await route(requirement.text, { limit: 4 })).map((fact) => fact.id)
      const measured = runs.flatMap((run) =>
        run.reviews.filter((one) => one.jobId === list.jobId).map((one) => one.offered[at]),
      )
      await compare("review", `${list.jobId}/${at + 1}`, shipped, measured)
    }
  }

  for (const jobId of new Set(runs.flatMap((run) => run.resumes.map((one) => one.jobId)))) {
    const posting = postings.get(jobId)!
    const shipped = (await route(`${posting.title}\n${posting.description}`, { limit: 40 })).map(
      (fact) => fact.id,
    )
    const measured = runs.flatMap((run) =>
      run.resumes.filter((one) => one.jobId === jobId).map((one) => one.offered),
    )
    await compare("resume", jobId, shipped, measured)
  }

  for (const part of ["chat", "review", "resume"]) {
    const of = found.filter((one) => one.part === part)
    console.log(
      `${part}: ${of.filter((one) => one.same).length} of ${of.length} lists identical, ${of.reduce((sum, one) => sum + one.chars, 0)} chars added in all`,
    )
  }
  expect(found.length).toBeGreaterThan(0)
  // #85's figure is chat tokens a turn, so chat must send the same facts; a review or a resume may differ, and
  // what each difference adds is printed above.
  expect(found.filter((one) => one.part === "chat" && !one.same)).toEqual([])
})
