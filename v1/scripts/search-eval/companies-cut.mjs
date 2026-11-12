// How the "companies" source narrows the board index for this profile: title matches, location, and the 150 cap.
// Usage: node --env-file=.env --import ./scripts/ts-register.mjs scripts/search-eval/companies-cut.mjs
import { query } from "../../lib/db.ts"
import { eligibility, homeFrom } from "../../lib/eligibility.ts"
import { matchesTitle } from "../../lib/jobs/search-plan.ts"
import { currentKnowledgeBase } from "../../lib/knowledge.ts"

const kb = await currentKnowledgeBase()
const home = homeFrom(kb.profile, kb.preferences)
const plan = (await query("select plan from search_plan"))[0].plan.titles.map((t) => t.title)
const rows = await query("select title, location, remote, posted_at from ats_postings")
const matched = rows.filter((r) => matchesTitle(r.title, plan))
const open = matched.filter((r) => eligibility(r, home).verdict !== "ineligible")
console.log({ index: rows.length, titleMatched: matched.length, notRuledOut: open.length })
console.log(Object.fromEntries(plan.map((t) => [t, open.filter((r) => matchesTitle(r.title, [t])).length])))
const kept = open.sort((a, b) => b.posted_at.localeCompare(a.posted_at)).slice(0, 150)
console.log(`150 kept: posted ${kept.at(-1)?.posted_at.slice(0, 10)} or later, ${kept.filter((r) => eligibility(r, home).verdict === "eligible").length} certainly hire in ${home.country}`)
process.exit(0)
