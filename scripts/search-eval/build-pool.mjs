// Gathers the candidate pool for the search eval's ground truth, independent of the app's own query logic: every
// company-board posting with a software title that could hire the candidate, plus broad pulls from each job board.
// Usage: node --env-file=.env --import ./scripts/ts-register.mjs scripts/search-eval/build-pool.mjs
import { writeFile } from "node:fs/promises"

import { query } from "../../lib/db.ts"
import { eligibility, homeFrom } from "../../lib/eligibility.ts"
import { getJson } from "../../lib/jobs/http.ts"
import { currentKnowledgeBase } from "../../lib/knowledge.ts"
import { htmlToText } from "../../lib/text.ts"

const OUT = ".audit/search-eval/pool-raw.json"
const kb = await currentKnowledgeBase()
const home = homeFrom(kb.profile, kb.preferences)

const SOFTWARE =
  "(full[- ]?stack|front[- ]?end|back[- ]?end|software (engineer|developer)|web (developer|engineer)|react|node|typescript|javascript|next\\.?js|product engineer|application (developer|engineer)|mern|mobile (developer|engineer)|programmer|developer|engineer)"
const OUT_OF_REACH = "(staff|principal|director|manager|head of|\\bvp\\b|intern|distinguished|chief)"
const NOT_SOFTWARE =
  "(sales|support|data scien|machine learning|\\bml\\b|devops|sre|site reliab|security|network|hardware|electrical|mechanical|civil|qa |quality|test|embedded|firmware|solutions engineer|customer|analyst|recruit|designer)"

const pool = []
const add = (origin, p) => pool.push({ ...p, origins: [origin] })

const ats = await query(
  `select id, ats, slug, company, title, location, remote, url, posted_at, description from ats_postings
   where title ~* $1 and title !~* $2 and title !~* $3`,
  [SOFTWARE, OUT_OF_REACH, NOT_SOFTWARE]
)
let atsKept = 0
for (const r of ats) {
  if (eligibility(r, home).verdict === "ineligible") continue
  atsKept++
  add(`index:${r.ats}`, {
    id: r.id,
    title: r.title,
    company: r.company,
    location: r.location || (r.remote ? "Remote" : ""),
    remote: r.remote,
    url: r.url,
    postedAt: r.posted_at,
    description: r.description ?? "",
  })
}
console.log(`company index: ${ats.length} software titles, ${atsKept} not ruled out by location`)

const settle = async (label, work) => {
  try {
    const n = await work()
    console.log(`${label}: ${n}`)
  } catch (e) {
    console.log(`${label}: FAILED ${e.message}`)
  }
}

await settle("remotive", async () => {
  const { jobs } = await getJson("https://remotive.com/api/remote-jobs?category=software-dev")
  for (const j of jobs)
    add("board:remotive", {
      id: `remotive:${j.id}`,
      title: j.title,
      company: j.company_name,
      location: j.candidate_required_location || "Remote",
      remote: true,
      url: j.url,
      postedAt: j.publication_date,
      description: htmlToText(j.description),
    })
  return jobs.length
})

const BROAD = ["full stack", "fullstack", "react", "node", "typescript", "javascript", "frontend", "backend", "software engineer", "next.js", "product engineer", "web developer", "react native", "mern"]

await settle("himalayas", async () => {
  let n = 0
  for (const q of BROAD)
    for (const country of [`&country=${encodeURIComponent(home.country.replace(/\b\w/g, (c) => c.toUpperCase()))}`, ""]) {
      const { jobs } = await getJson(`https://himalayas.app/jobs/api/search?q=${encodeURIComponent(q)}${country}`)
      for (const j of jobs) {
        n++
        add(`board:himalayas`, {
          id: `himalayas:${j.guid}`,
          title: j.title,
          company: j.companyName,
          location: j.locationRestrictions?.length ? j.locationRestrictions.join(", ") : "Worldwide",
          remote: true,
          url: j.applicationLink || j.guid,
          postedAt: j.pubDate ? new Date(j.pubDate * 1000).toISOString() : "",
          description: htmlToText(j.description || j.excerpt || ""),
        })
      }
    }
  return n
})

await settle("jobicy", async () => {
  let n = 0
  for (const tag of BROAD)
    for (const geo of ["&geo=apac", ""]) {
      const { jobs = [] } = await getJson(`https://jobicy.com/api/v2/remote-jobs?count=50&tag=${encodeURIComponent(tag)}${geo}`)
      for (const j of jobs) {
        n++
        add("board:jobicy", {
          id: `jobicy:${j.id}`,
          title: htmlToText(j.jobTitle),
          company: j.companyName,
          location: j.jobGeo || "Remote",
          remote: true,
          url: j.url,
          postedAt: j.pubDate,
          description: htmlToText(j.jobDescription || j.jobExcerpt || ""),
        })
      }
      await new Promise((r) => setTimeout(r, 400))
    }
  return n
})

await settle("remoteok", async () => {
  let n = 0
  for (const tag of ["", "javascript", "react", "node", "typescript", "full stack", "backend", "frontend", "dev", "engineer"]) {
    const data = await getJson(`https://remoteok.com/api${tag ? `?tag=${encodeURIComponent(tag)}` : ""}`)
    for (const j of data.filter((j) => "position" in j)) {
      n++
      add("board:remoteok", {
        id: `remoteok:${j.id}`,
        title: j.position,
        company: j.company,
        location: j.location || "Remote",
        remote: true,
        url: j.url,
        postedAt: j.date,
        description: htmlToText(j.description ?? ""),
      })
    }
    await new Promise((r) => setTimeout(r, 1500))
  }
  return n
})

await settle("arbeitnow", async () => {
  let n = 0
  for (let page = 1; page <= 5; page++) {
    const { data } = await getJson(`https://www.arbeitnow.com/api/job-board-api?page=${page}`)
    for (const j of data) {
      n++
      add("board:arbeitnow", {
        id: `arbeitnow:${j.slug}`,
        title: j.title,
        company: j.company_name,
        location: j.location || (j.remote ? "Remote" : ""),
        remote: j.remote,
        url: j.url,
        postedAt: new Date(j.created_at * 1000).toISOString(),
        description: htmlToText(j.description ?? ""),
      })
    }
  }
  return n
})

const boardsKept = pool.filter((p) => {
  if (p.origins[0].startsWith("index:")) return true
  const t = p.title
  return (
    new RegExp(SOFTWARE, "i").test(t) &&
    !new RegExp(OUT_OF_REACH, "i").test(t) &&
    !new RegExp(NOT_SOFTWARE, "i").test(t) &&
    eligibility(p, home).verdict !== "ineligible"
  )
})
const byId = new Map()
for (const p of boardsKept) {
  const prev = byId.get(p.id)
  if (prev) prev.origins = [...new Set([...prev.origins, ...p.origins])]
  else byId.set(p.id, p)
}
const out = [...byId.values()]
await writeFile(OUT, JSON.stringify({ builtAt: new Date().toISOString(), home, postings: out }, null, 1))
const count = {}
for (const p of out) for (const o of p.origins) count[o] = (count[o] ?? 0) + 1
console.log(`pool: ${out.length} unique postings`, count)
process.exit(0)
