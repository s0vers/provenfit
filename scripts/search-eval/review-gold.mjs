// Prints each label-2 candidate with its liveness and the sentences that decide it (where it hires, years asked,
// stack named), so a person can confirm or reject it; writes gold-review.json for the confirmations.
// Usage: node --env-file=.env --import ./scripts/ts-register.mjs scripts/search-eval/review-gold.mjs
import { readFile, writeFile } from "node:fs/promises"

import { checkPostings } from "../../lib/jobs/liveness.ts"

const DIR = ".audit/search-eval"
const strong = (file, pool) =>
  readFile(`${DIR}/${file}`, "utf8")
    .then((text) => JSON.parse(text).postings)
    .catch(() => [])
    .then((ps) => ps.filter((p) => p.judged?.label === 2).map((p, index) => ({ ...p, pool, index })))
const candidates = [...(await strong("pool-screened.json", "pool")), ...(await strong("web-pool-screened.json", "web"))]
const live = await checkPostings(candidates.map((p) => p.url))

const sentences = (text) => text.replace(/\s+/g, " ").split(/(?<=[.!?•])\s+/)
const pick = (text, re, n) =>
  sentences(text)
    .filter((s) => re.test(s))
    .slice(0, n)
    .map((s) => s.slice(0, 220))
const { home } = JSON.parse(await readFile(`${DIR}/pool-raw.json`, "utf8"))
const HOME = new RegExp(`(${home.places.join("|")})`, "i")
const WHERE = /(worldwide|anywhere|global|apac|asia|time ?zone|located in|based in|countr|eligible|authori[sz]|visa|reside|onsite|on-site|hybrid|relocat|\bus\b|united states|europe|\beu\b|emea|latam|canada|uk\b)/i
const YEARS = /(\d+\+?\s*(-|to)?\s*\d*\+?\s*years?|years? of)/i
const STACK = /(typescript|javascript|react|next\.?js|node|express|postgres|full[- ]?stack)/i

const out = candidates.map((p, i) => ({
  pool: p.pool,
  index: p.index,
  key: p.key ?? null,
  id: p.id,
  title: p.title,
  company: p.company,
  location: p.location,
  url: p.url,
  origins: p.origins,
  postedAt: p.postedAt,
  judged: p.judged,
  live: live[i],
  where: pick(p.description, { test: (t) => WHERE.test(t) || HOME.test(t) }, 3),
  years: pick(p.description, YEARS, 2),
  stack: pick(p.description, STACK, 1),
}))
await writeFile(`${DIR}/gold-candidates.json`, JSON.stringify(out, null, 1))
out.forEach((c) => {
  console.log(`\n[${c.pool} ${c.index}] ${c.title} @ ${c.company} | ${c.location} | ${c.live.status}${c.live.reason ? ` (${c.live.reason})` : ""} | ${c.postedAt?.slice(0, 10)} | ${c.origins.join(",")}`)
  console.log(`    ${c.url}`)
  console.log(`    judge: ${c.judged.hires} | ${c.judged.reason}`)
  for (const s of c.where) console.log(`    where: ${s}`)
  for (const s of c.years) console.log(`    years: ${s}`)
  for (const s of c.stack) console.log(`    stack: ${s}`)
})
process.exit(0)
