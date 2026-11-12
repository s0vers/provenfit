// Narrows the raw pool to labeled candidates: a lenient title screen on the fast model, descriptions fetched for
// company-board postings that pass, a description screen on the mid model, then the frozen rubric on the smart model.
// Usage: node --env-file=.env --import ./scripts/ts-register.mjs scripts/search-eval/screen-pool.mjs
import { readFile, writeFile } from "node:fs/promises"

import { z } from "zod"

import { query } from "../../lib/db.ts"
import { atsApis, atsIds } from "../../lib/jobs/ats.ts"
import { currentKnowledgeBase } from "../../lib/knowledge.ts"
import { generateJson } from "../../lib/llm.ts"
import { jobKey, urlKey } from "./identity.mjs"
import { appendLabels, candidateBlock, judgePostings, readLabels } from "./rubric.mjs"

const runId = `eval-gold-${Date.now().toString(36)}`
const kb = await currentKnowledgeBase()
const { postings } = JSON.parse(await readFile(".audit/search-eval/pool-raw.json", "utf8"))
console.log(`run ${runId}: ${postings.length} pool postings`)

const TitleScreen = z.object({ keep: z.array(z.number().int()).describe("Line numbers worth reading in full") })
const TITLE_SYSTEM = `You screen job titles for one candidate before anyone reads the postings. Keep every line that could plausibly be a software role in their stack at a level they could reach: full-stack, frontend, backend, web, product, mobile, or generic software engineer and developer titles. Drop clearly other fields, other stacks named in the title (such as Java, .NET, PHP, Go, Rust, iOS, Android, Salesforce, SAP), and staff, principal, or manager levels. When unsure, keep it.`

const titled = []
for (let i = 0; i < postings.length; i += 250) {
  const group = postings.slice(i, i + 250)
  const lines = group.map((p, k) => `${k}. ${p.title} | ${p.company} | ${p.location}`).join("\n")
  const { value } = await generateJson(TitleScreen, {
    purpose: "rerank",
    runId,
    context: `CANDIDATE\n${candidateBlock(kb)}`,
    system: TITLE_SYSTEM,
    parts: [{ type: "text", text: lines }],
  })
  for (const k of value.keep) if (group[k]) titled.push(group[k])
}
console.log(`title screen kept ${titled.length}`)

const describers = Object.fromEntries(atsIds.map((a) => [a, atsApis[a].describer()]))
const needText = titled.filter((p) => !p.description && p.origins.some((o) => o.startsWith("index:")))
let next = 0
await Promise.all(
  Array.from({ length: 8 }, async () => {
    while (next < needText.length) {
      const p = needText[next++]
      const [ats, slug] = p.id.split(":")
      try {
        p.description = await describers[ats](slug, p.id.slice(`${ats}:${slug}:`.length))
        await query("update ats_postings set description = $2 where id = $1", [p.id, p.description])
      } catch {
        p.description = ""
      }
    }
  })
)
const readable = titled.filter((p) => p.description.length > 80)
console.log(`descriptions fetched for ${needText.length}; ${readable.length} readable`)

const prescreen = await judgePostings(kb, readable, { purpose: "screen-posting", batch: 10, chars: 2500, runId })
const promising = readable.filter((p) => (prescreen.get(p.id)?.label ?? 1) >= 1)
console.log(`mid-model prescreen kept ${promising.length}`)

const known = await readLabels()
const unlabeled = promising.filter((p) => !known.has(jobKey(p)))
const labels = await judgePostings(kb, unlabeled, { purpose: "judge", runId })
await appendLabels(
  unlabeled
    .filter((p) => labels.has(p.id))
    .map((p) => ({ key: jobKey(p), url: urlKey(p.url), id: p.id, ...labels.get(p.id), judgedAt: new Date().toISOString() }))
)
const screened = promising.map((p) => ({ ...p, judged: labels.get(p.id) ?? known.get(jobKey(p)) ?? null }))
await writeFile(".audit/search-eval/pool-screened.json", JSON.stringify({ runId, postings: screened }, null, 1))
const dist = {}
for (const p of screened) dist[p.judged?.label ?? "none"] = (dist[p.judged?.label ?? "none"] ?? 0) + 1
console.log("smart-model labels", dist)
process.exit(0)
