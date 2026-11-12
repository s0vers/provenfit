// Writes gold.json from the reviewed candidates and the hand decisions in gold-decisions.json.
// Usage: node scripts/search-eval/finalize-gold.mjs
import { readFile, writeFile } from "node:fs/promises"

import { jobKey, urlKey } from "./identity.mjs"
import { appendLabels } from "./rubric.mjs"

const DIR = ".audit/search-eval"
const candidates = JSON.parse(await readFile(`${DIR}/gold-candidates.json`, "utf8"))
const decisions = JSON.parse(await readFile(`${DIR}/gold-decisions.json`, "utf8"))
const pick = ({ title, company, url, location }) => ({ title, company, url, location })

const groups = Object.entries(decisions)
  .filter(([, d]) => d.keep)
  .flatMap(([pool, d]) => d.keep.map((i) => ({ pool, i, d })))
const postings = groups.map(({ pool, i, d }) => {
  const c = candidates.find((x) => x.pool === pool && x.index === i)
  if (!c) throw new Error(`no candidate ${pool}[${i}]`)
  const aliases = (d.aliases?.[i] ?? []).map((a) => {
    const [p, n] = typeof a === "string" ? a.split(":") : [pool, a]
    return pick(candidates.find((x) => x.pool === p && x.index === Number(n)))
  })
  return { inGold: true, key: jobKey(c), ...pick(c), origins: c.origins, judged: c.judged, live: c.live, aliases }
})
// A hand rejection outranks the rubric: closed postings are weak, the rest only acceptable.
const overrides = Object.entries(decisions).flatMap(([pool, d]) =>
  Object.entries(d.reject ?? {}).map(([i, reason]) => {
    const c = candidates.find((x) => x.pool === pool && x.index === Number(i))
    return { key: jobKey(c), url: urlKey(c.url), id: c.id, label: /closed/.test(reason) ? 0 : /alias|repost/.test(reason) ? 2 : 1, hires: c.judged.hires, reason: `hand: ${reason}`, judgedAt: new Date().toISOString(), hand: true }
  })
)
await appendLabels(overrides)
await writeFile(`${DIR}/gold.json`, JSON.stringify({ builtAt: new Date().toISOString(), rule: decisions.rule, postings }, null, 1))
console.log(`gold: ${postings.length} postings; ${overrides.length} hand overrides`, Object.fromEntries(Object.entries(Object.groupBy(postings, (p) => p.origins.join("+"))).map(([k, v]) => [k, v.length])))
