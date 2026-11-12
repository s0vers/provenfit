// Labels the postings found by hand on the web with the same frozen rubric, judging each on its page text when the
// page can be read and on the finder's notes otherwise.
// Usage: node --env-file=.env --import ./scripts/ts-register.mjs scripts/search-eval/label-web-pool.mjs <web-pool.json>
import { readFile, writeFile } from "node:fs/promises"

import { currentKnowledgeBase } from "../../lib/knowledge.ts"
import { publicFetch } from "../../lib/jobs/public-fetch.ts"
import { htmlToText } from "../../lib/text.ts"
import { jobKey, urlKey } from "./identity.mjs"
import { appendLabels, judgePostings } from "./rubric.mjs"

const kb = await currentKnowledgeBase()
const found = JSON.parse(await readFile(process.argv[2], "utf8"))
const pageText = async (url) => {
  try {
    const response = await publicFetch(new URL(url), { signal: AbortSignal.timeout(15000), headers: { "user-agent": "Mozilla/5.0" } })
    return response.ok ? htmlToText(await response.text()).slice(0, 6000) : ""
  } catch {
    return ""
  }
}
const postings = []
for (const [i, f] of found.entries()) {
  const text = await pageText(f.url)
  postings.push({
    id: `manual:${i}`,
    title: f.title,
    company: f.company,
    location: f.location,
    remote: f.remote,
    url: f.url,
    postedAt: f.postedAt,
    origins: ["manual-web"],
    description: `${f.eligibilityQuote}\n${f.stackQuote}\n${f.description}${text.length > 400 ? `\nPAGE TEXT\n${text}` : ""}`,
  })
}
const labels = await judgePostings(kb, postings, { purpose: "judge", runId: `eval-gold-web-${Date.now().toString(36)}` })
const screened = postings.map((p) => ({ ...p, key: jobKey(p), judged: labels.get(p.id) ?? null }))
await appendLabels(screened.filter((p) => p.judged).map((p) => ({ key: p.key, url: urlKey(p.url), id: p.id, ...p.judged, judgedAt: new Date().toISOString() })))
await writeFile(".audit/search-eval/web-pool-screened.json", JSON.stringify({ postings: screened }, null, 1))
const dist = {}
for (const p of screened) dist[p.judged?.label ?? "none"] = (dist[p.judged?.label ?? "none"] ?? 0) + 1
console.log("web pool labels", dist)
process.exit(0)
