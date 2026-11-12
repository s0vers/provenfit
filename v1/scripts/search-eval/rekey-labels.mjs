// Recomputes label keys after a change to jobKey, for every label whose posting is in a screened pool file, and
// stamps title and company on each row so later rekeys need no pool. Rows it cannot place are kept as they are.
// Usage: node scripts/search-eval/rekey-labels.mjs
import { readFile, writeFile } from "node:fs/promises"

import { jobKey } from "./identity.mjs"

const DIR = ".audit/search-eval"
const pools = await Promise.all(
  ["pool-screened.json", "web-pool-screened.json"].map((f) => readFile(`${DIR}/${f}`, "utf8").then((t) => JSON.parse(t).postings))
)
const byId = new Map(pools.flat().map((p) => [p.id, p]))
const rows = (await readFile(`${DIR}/labels.jsonl`, "utf8")).split("\n").filter(Boolean).map((l) => JSON.parse(l))
let moved = 0
let unplaced = 0
const out = rows.map((r) => {
  const p = byId.get(r.id) ?? (r.title ? r : null)
  if (!p) {
    unplaced++
    return r
  }
  const key = jobKey(p)
  if (key !== r.key) moved++
  return { ...r, key, title: p.title, company: p.company }
})
await writeFile(`${DIR}/labels.jsonl`, out.map((r) => JSON.stringify(r)).join("\n") + "\n")
console.log(`${rows.length} labels: ${moved} rekeyed, ${unplaced} not in a pool file (auto labels from runs)`)
