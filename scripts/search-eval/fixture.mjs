// The fictional search eval, for anyone without the maintainer's private gold set: the fixture resume's knowledge
// base and search plan (knowledge.json, from build-fixture.mjs), and hand-labeled postings (postings.json) that
// every board answers with, in that board's own JSON. Nothing leaves the machine for a board, so runs repeat.
import { readFile } from "node:fs/promises"

import { jobKey, titleKey } from "./identity.mjs"

const DIR = "scripts/fixtures/search-eval"
const knowledge = JSON.parse(await readFile(`${DIR}/knowledge.json`, "utf8"))
const { postings } = JSON.parse(await readFile(`${DIR}/postings.json`, "utf8"))

/** Gold counts a job once however many boards list it; the other listings are its aliases. */
export const fixtureGold = Object.values(Object.groupBy(postings.filter((p) => p.gold), jobKey)).map(([first, ...rest]) => ({
  inGold: true,
  key: jobKey(first),
  title: first.title,
  company: first.company,
  url: first.url,
  location: first.location,
  aliases: rest.map(({ title, company, url }) => ({ title, company, url })),
}))

/** Every posting is labeled by hand, so precision needs no model. */
export const fixtureLabels = new Map(postings.map((p) => [jobKey(p), p.label]))

/** Loads the knowledge base, the plan, and the company boards into an empty database. */
export async function loadFixture(query, dimensions) {
  const { profile, chunks, plan } = knowledge
  await query("insert into profile (id, profile, preferences, resume_file_name, embedding_model) values (1, $1, $2, $3, '')", [
    profile.profile,
    profile.preferences,
    profile.resume_file_name,
  ])
  // A placeholder vector with no model: the app embeds these facts again on its first read of the knowledge base.
  const placeholder = `[1${",0".repeat(dimensions - 1)}]`
  for (const c of chunks)
    await query(
      `insert into chunks (id, kind, title, header, context, text, experience_index, status, source, note, content_hash, embedding, embedding_model)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, '')`,
      [c.id, c.kind, c.title, c.header, c.context, c.text, c.experience_index, c.status, c.source, c.note, c.content_hash, placeholder]
    )
  await query("insert into search_plan (id, plan) values (1, $1)", [plan])
  // Every listed board counts as read and empty, so a search reads no board itself; the fixture boards hold the postings.
  for (const ats of ["greenhouse", "lever", "ashby"]) {
    const slugs = (await readFile(`data/ats-boards/${ats}.csv`, "utf8")).split("\n").slice(1).filter(Boolean).map((l) => l.slice(0, l.indexOf(",")))
    await query("insert into ats_boards (ats, slug, name, checked_at, job_count) select $1, s, s, now(), 0 from unnest($2::text[]) s on conflict do nothing", [ats, slugs])
  }
  for (const p of postings.filter((p) => p.source === "companies")) {
    await query(
      `insert into ats_boards (ats, slug, name, checked_at, job_count) values ($1, $2, $3, now(), 1)
       on conflict (ats, slug) do update set job_count = ats_boards.job_count + 1`,
      [p.ats, p.slug, p.company]
    )
    await query(
      `insert into ats_postings (id, ats, slug, company, title, location, remote, url, posted_at, description)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [`${p.ats}:${p.slug}:${p.id}`, p.ats, p.slug, p.company, p.title, p.location, p.remote, p.url, p.postedAt, p.description]
    )
  }
}

const LEVELS = new Set(["senior", "sr", "junior", "jr", "lead", "staff", "principal"])

/** A keyword board's search: every word of the query in the title or tags, seniority aside unless that is all it asks. */
function searched(source, q) {
  const all = titleKey(q ?? "").split(" ").filter(Boolean)
  const need = all.some((w) => !LEVELS.has(w)) ? all.filter((w) => !LEVELS.has(w)) : all
  return postings.filter((p) => {
    if (p.source !== source) return false
    const have = new Set(titleKey(`${p.title} ${p.tags.join(" ")}`).split(" "))
    return need.every((w) => have.has(w))
  })
}

const seconds = (iso) => Math.floor(Date.parse(iso) / 1000)
const ofSource = (source) => postings.filter((p) => p.source === source)

/** What each board API answers for `url`, in its own shape; any other board API answers 404. */
export function fixtureResponse(url) {
  const u = new URL(url)
  const json = (body) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } })
  if (u.host === "remotive.com")
    return json({
      jobs: ofSource("remotive").map((p) => ({
        id: p.id,
        url: p.url,
        title: p.title,
        company_name: p.company,
        tags: p.tags,
        publication_date: p.postedAt,
        candidate_required_location: p.location,
        description: p.description,
      })),
    })
  if (u.host === "himalayas.app")
    return json({
      jobs: searched("himalayas", u.searchParams.get("q")).map((p) => ({
        title: p.title,
        excerpt: p.description.slice(0, 200),
        companyName: p.company,
        locationRestrictions: [p.location],
        categories: p.tags,
        description: p.description,
        pubDate: seconds(p.postedAt),
        applicationLink: p.url,
        guid: p.url,
      })),
    })
  if (u.host === "jobicy.com")
    return json({
      jobs: searched("jobicy", u.searchParams.get("tag")).map((p) => ({
        id: p.id,
        url: p.url,
        jobTitle: p.title,
        companyName: p.company,
        jobIndustry: p.tags,
        jobGeo: p.location,
        jobExcerpt: p.description.slice(0, 200),
        jobDescription: p.description,
        pubDate: p.postedAt,
      })),
    })
  if (u.host === "remoteok.com")
    return json([
      { legal: "Fixture" },
      ...searched("remoteok", u.searchParams.get("tag")).map((p) => ({
        id: p.id,
        date: p.postedAt,
        company: p.company,
        position: p.title,
        tags: p.tags,
        description: p.description,
        location: p.location,
        url: p.url,
      })),
    ])
  if (u.host === "www.arbeitnow.com")
    return json({
      data: ofSource("arbeitnow").map((p) => ({
        slug: p.id,
        company_name: p.company,
        title: p.title,
        description: p.description,
        remote: p.remote,
        url: p.url,
        tags: p.tags,
        job_types: [],
        location: p.location,
        created_at: seconds(p.postedAt),
      })),
    })
  return new Response("Not in the fixture", { status: 404 })
}
