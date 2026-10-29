// Summarizes eval trials per label: median and range of recall, P@10, cost, and time, overall and per source.
// Usage: node scripts/search-eval/report.mjs <label> [label...]
import { readFile } from "node:fs/promises"

const rows = (await readFile(".audit/search-eval/runs.jsonl", "utf8")).split("\n").filter(Boolean).map((l) => JSON.parse(l))
const stat = (xs, digits = 2) => {
  const s = xs.filter((x) => x !== null && x !== undefined).sort((a, b) => a - b)
  if (!s.length) return "-"
  const mid = s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
  return s[0] === s.at(-1) ? mid.toFixed(digits) : `${mid.toFixed(digits)} (${s[0].toFixed(digits)}-${s.at(-1).toFixed(digits)})`
}

for (const label of process.argv.slice(2)) {
  // A back-to-back trial is scored on its second search.
  const runs = rows.filter((r) => r.label === label && r.pass !== 1)
  if (!runs.length) continue
  if (new Set(runs.map((r) => Boolean(r.fixture))).size > 1)
    throw new Error(`${label} mixes fixture and real-profile trials; give each its own label`)
  console.log(`\n## ${label}: ${runs.length} trials, ${runs[0].gold} gold postings${runs[0].fixture ? ", fixture profile" : ""}${runs[0].backToBack ? ", second of two searches with seen-memory on" : ""}`)
  console.log(`| metric | median (range) |\n|---|---|`)
  for (const [name, f, d] of [
    ["recall, fetched by any source", (r) => r.recall.fetched],
    ["recall, after filter and embed cap", (r) => r.recall.embedded],
    ["recall, top 25 shown", (r) => r.recall.top25],
    ["recall, top 10", (r) => r.recall.top10],
    ["P@10 good (label 2)", (r) => r.precision10.good],
    ["P@10 acceptable (label 1+)", (r) => r.precision10.acceptable],
    ["cost per run, $", (r) => r.cost.total, 3],
    ["cost of search only (web, rerank), $", (r) => r.cost.search, 3],
    ["seconds to ranked list", (r) => r.seconds.toRanked, 0],
    ["seconds total", (r) => r.seconds.total, 0],
    ...(runs[0].backToBack ? [["gold the first search fetched and never reviewed", (r) => r.backToBack.unreviewedFirst.length, 0], ["of those, ranked by the second", (r) => r.backToBack.rankedAgain.length, 0]] : []),
  ])
    console.log(`| ${name} | ${stat(runs.map(f), d)} |`)
  console.log(`\n| source | postings fetched | gold fetched (of ${runs[0].gold}) | in top 10 | good in top 10 | seconds |\n|---|---|---|---|---|---|`)
  for (const s of Object.keys(runs[0].perSource)) {
    const v = runs.map((r) => r.perSource[s])
    console.log(`| ${s} | ${stat(v.map((x) => x.raw), 0)} | ${stat(v.map((x) => x.goldFound.length), 0)} | ${stat(v.map((x) => x.inTop10), 0)} | ${stat(v.map((x) => x.goodInTop10), 0)} | ${stat(v.map((x) => x.seconds), 1)} |`)
  }
  const errors = runs.flatMap((r) => Object.entries(r.perSource).filter(([, v]) => v.error).map(([s, v]) => `${s}: ${v.error}`))
  if (errors.length) console.log(`\nsource errors: ${errors.join("; ")}`)
  console.log(`unlabeled in top 10: ${runs.map((r) => r.precision10.unlabeled).join(", ")}; board responses replayed/recorded: ${runs.map((r) => `${r.http.replayed}/${r.http.recorded}`).join(", ")}`)
}
