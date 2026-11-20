import { readdirSync, readFileSync } from "node:fs"

import { expect, test } from "vitest"

import { query } from "@/lib/db/client"
import { mentions } from "@/lib/jobs/terms"
import { rankJobs } from "@/lib/jobs/matches"
import { savePostings } from "@/lib/jobs/save"
import { ingest } from "@/lib/knowledge/ingest"
import { refreshMap } from "@/lib/knowledge/map"
import { retrieve } from "@/lib/knowledge/retrieve"
import { factsBacking } from "@/lib/skills/ats-check"

type Keyword = { term: string; supported: boolean }
type Profile = {
  name: string
  facts: string[]
  postings: {
    id: string
    title: string
    company: string
    description: string
    fit: boolean
    keywords: Keyword[]
  }[]
}

const folder = "evals/ranking/profiles"
const profiles: Profile[] = readdirSync(folder).map((file) =>
  JSON.parse(readFileSync(`${folder}/${file}`, "utf8")),
)

function auc(rows: { fit: boolean; score: number }[]) {
  const fit = rows.filter((row) => row.fit).map((row) => row.score)
  const unfit = rows.filter((row) => !row.fit).map((row) => row.score)
  let wins = 0
  for (const a of fit) for (const b of unfit) wins += a > b ? 1 : a === b ? 0.5 : 0
  return wins / (fit.length * unfit.length)
}

function judged(said: (Keyword & { said: boolean })[]) {
  const right = said.filter((one) => one.said && one.supported).length
  const wrong = said.filter((one) => one.said && !one.supported).length
  const supported = said.filter((one) => one.supported).length
  return { precision: right / (right + wrong), recall: right / supported }
}

test("the profile map's node score and spellings, on users unlike each other", async () => {
  const report: Record<string, Record<string, number | string>> = {}
  for (const profile of profiles) {
    await query("truncate documents, jobs, map_names, map_nodes, map_build cascade")
    await ingest({
      collection: "resume",
      origin: "upload",
      name: `${profile.name}.txt`,
      content: profile.facts.join("\n"),
      facts: profile.facts,
    })
    await refreshMap()
    await savePostings(
      profile.postings.map((posting) => ({
        source: "fixture",
        externalId: posting.id,
        url: `https://jobs.example/${posting.id}`,
        title: posting.title,
        company: posting.company,
        location: "",
        remote: false,
        salary: "",
        postedAt: "",
        tags: [],
        description: posting.description,
      })),
    )
    await rankJobs()
    const scored = await query<{ external_id: string; likeness: number; rank: number }>(
      `select j.external_id, j.rank::float8 as rank,
              (select avg(1 - (c.embedding <=> j.embedding)) from (
                select embedding from chunks c where c.retired_at is null
                order by c.embedding <=> j.embedding limit 3) c)::float8 as likeness
       from jobs j`,
    )
    const nodes = await query<{ kind: string }>(
      "select kind from map_nodes where not hidden and kind in ('skill', 'tool')",
    )
    const rows = profile.postings.map((posting) => ({
      fit: posting.fit,
      ...scored.find((one) => one.external_id === posting.id)!,
    }))
    const backed = await factsBacking()
    const keywords = profile.postings.flatMap((posting) => posting.keywords)
    const before = await Promise.all(
      keywords.map(async (one) => ({
        ...one,
        said: (await retrieve(one.term, { limit: 3 })).some((fact) =>
          mentions(fact.text, one.term),
        ),
      })),
    )
    const after = await Promise.all(
      keywords.map(async (one) => ({ ...one, said: await backed(one.term) })),
    )
    const ats = { before: judged(before), after: judged(after) }
    const moved = after
      .filter((one, at) => one.said !== before[at].said)
      .map((one) => `${one.term}${one.supported ? "" : " (wrong)"}`)
    report[profile.name] = {
      facts: profile.facts.length,
      skillNodes: nodes.filter((node) => node.kind === "skill").length,
      toolNodes: nodes.filter((node) => node.kind === "tool").length,
      postings: rows.length,
      fit: rows.filter((row) => row.fit).length,
      aucLikeness: auc(rows.map((row) => ({ fit: row.fit, score: row.likeness }))),
      aucRank: auc(rows.map((row) => ({ fit: row.fit, score: row.rank }))),
      keywords: keywords.length,
      supported: keywords.filter((one) => one.supported).length,
      atsPrecisionBefore: ats.before.precision,
      atsPrecisionAfter: ats.after.precision,
      atsRecallBefore: ats.before.recall,
      atsRecallAfter: ats.after.recall,
      atsChanged: moved.join(", "),
    }
  }
  console.log(JSON.stringify(report, null, 2))
  for (const result of Object.values(report)) {
    expect(result.aucRank).toBeGreaterThanOrEqual(result.aucLikeness as number)
    expect(result.atsRecallAfter).toBeGreaterThanOrEqual(result.atsRecallBefore as number)
    expect(result.atsPrecisionAfter).toBeGreaterThanOrEqual(result.atsPrecisionBefore as number)
  }
})
