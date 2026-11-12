// Classifies every stored posting against the current profile's home, to check the eligibility rules on real
// board data before and after changing them. Usage: node --import ./scripts/ts-register.mjs scripts/eligibility-report.mjs
import pg from "pg"

import { eligibility, homeFrom } from "../lib/eligibility.ts"

const db = new pg.Pool({ connectionString: process.env.DATABASE_URL ?? "postgres://provenfit:provenfit@localhost:7587/provenfit" })
const [{ profile, preferences }] = (await db.query("select profile, preferences from profile")).rows
const home = homeFrom(profile, preferences)
console.log("home", home)
const { rows } = await db.query("select posting from jobs")
const counts = { eligible: 0, unclear: 0, ineligible: 0 }
const samples = { eligible: [], unclear: [], ineligible: [] }
for (const { posting } of rows) {
  const e = eligibility(posting, home)
  counts[e.verdict]++
  if (samples[e.verdict].length < 8) samples[e.verdict].push(`${posting.location.slice(0, 60)} (${posting.source}${posting.remote ? ", remote" : ""}) -> ${e.reason.slice(0, 50)}`)
}
console.log(rows.length, "postings", counts)
for (const [verdict, list] of Object.entries(samples)) console.log(`\n${verdict}\n  ${list.join("\n  ")}`)
await db.end()
