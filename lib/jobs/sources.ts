import "server-only"

import type { JobPosting, SearchCriteria, SourceId } from "@/lib/domain"
import type { Home } from "@/lib/eligibility"
import { companyPostings } from "@/lib/jobs/ats"
import { getJson } from "@/lib/jobs/http"
import { matchesTitle, titleWords } from "@/lib/jobs/search-plan"
import { searchWebForJobs, WebSearchUnavailable } from "@/lib/jobs/web-search"
import { tokenize } from "@/lib/rag/lexical"
import { htmlToText } from "@/lib/text"

/** One search, as every source receives it. `home` lets a board that can filter by where it hires do so at the source. */
export type Search = {
  criteria: SearchCriteria
  /** The titles to look for, best first. */
  titles: string[]
  home: Home | null
  runId?: string
}

type JobSource = { fetch: (search: Search) => Promise<JobPosting[]> }

/** Keyword boards take one query per request and rate-limit bursts (Jobicy answers 429 at ten), so a few run at once. */
const QUERIES_AT_ONCE = 3

/**
 * Runs one board query per title, skipping titles that match the same postings, and merges the postings. Fails only
 * when every query failed.
 */
async function perTitle(
  titles: string[],
  fetchOne: (title: string) => Promise<JobPosting[]>
) {
  const distinct = [
    ...new Map(titles.map((t) => [titleWords(t).sort().join(" "), t])).values(),
  ]
  const settled: PromiseSettledResult<JobPosting[]>[] = []
  for (let i = 0; i < distinct.length; i += QUERIES_AT_ONCE)
    settled.push(
      ...(await Promise.allSettled(
        distinct.slice(i, i + QUERIES_AT_ONCE).map(fetchOne)
      ))
    )
  const failed = settled.find((r) => r.status === "rejected")
  if (failed && settled.every((r) => r.status === "rejected"))
    throw failed.reason
  const byId = new Map<string, JobPosting>()
  for (const r of settled)
    if (r.status === "fulfilled")
      for (const job of r.value) byId.set(job.id, job)
  return [...byId.values()]
}

const titleCase = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase())

/** RemoteOK serves some UTF-8 text decoded as Latin-1 ("QuÃ©"); undo it when that pattern shows. */
const fixMojibake = (s: string) =>
  /Ã.|â€/.test(s) ? Buffer.from(s, "latin1").toString("utf8") : s

/** ISO date for a board's timestamp, or "" when the board sent nothing usable. */
const isoDate = (value: string | number | null | undefined) => {
  if (value === null || value === undefined || value === "") return ""
  const date = new Date(typeof value === "number" ? value * 1000 : value)
  return Number.isNaN(date.getTime()) ? "" : date.toISOString()
}

/** Maps a board's items one at a time, so one malformed item is skipped instead of failing the whole board. */
function mapItems<T>(
  source: SourceId,
  items: T[],
  map: (item: T) => JobPosting
): JobPosting[] {
  const out: JobPosting[] = []
  let skipped = 0
  for (const item of items) {
    try {
      out.push(map(item))
    } catch {
      skipped++
    }
  }
  if (skipped)
    console.warn(
      `${source}: skipped ${skipped} malformed ${skipped === 1 ? "posting" : "postings"}`
    )
  return out
}

const money = (min?: number | null, max?: number | null, currency = "USD") =>
  min || max
    ? `${currency} ${[min, max]
        .filter(Boolean)
        .map((n) => Number(n).toLocaleString("en-US"))
        .join(" to ")}`
    : ""

export const jobSources: Record<SourceId, JobSource> = {
  remotive: {
    // Remotive asks for a handful of calls a day and returns the same list whatever the search, so it is read once.
    async fetch({ titles }) {
      const data = await getJson<{ jobs: RemotiveJob[] }>(
        "https://remotive.com/api/remote-jobs"
      )
      const wanted = data.jobs.filter((j) => matchesTitle(j.title, titles))
      return mapItems("remotive", wanted, (j) => ({
        id: `remotive:${j.id}`,
        source: "remotive",
        title: j.title,
        company: j.company_name,
        location: j.candidate_required_location || "Remote",
        remote: true,
        url: j.url,
        description: htmlToText(j.description),
        tags: j.tags ?? [],
        salary: j.salary ?? "",
        postedAt: isoDate(j.publication_date),
      }))
    },
  },
  himalayas: {
    async fetch({ criteria, titles, home }) {
      const country =
        home && criteria.onlyEligible
          ? `&country=${encodeURIComponent(titleCase(home.country))}`
          : ""
      return perTitle(titles, async (title) => {
        const data = await getJson<{ jobs: HimalayasJob[] }>(
          `https://himalayas.app/jobs/api/search?q=${encodeURIComponent(title)}${country}`
        )
        return mapItems("himalayas", data.jobs, (j) => ({
          id: `himalayas:${j.guid}`,
          source: "himalayas",
          title: j.title,
          company: j.companyName,
          location: j.locationRestrictions?.length
            ? j.locationRestrictions.join(", ")
            : "Worldwide",
          remote: true,
          url: j.applicationLink || j.guid,
          description: htmlToText(j.description || j.excerpt),
          tags: [
            ...(j.categories ?? []).map((c) => c.replace(/-/g, " ")),
            ...(j.seniority ? [String(j.seniority)] : []),
          ],
          salary: money(j.minSalary, j.maxSalary, j.currency),
          postedAt: isoDate(j.pubDate),
        }))
      })
    },
  },
  jobicy: {
    async fetch({ criteria, titles, home }) {
      const geo =
        home && criteria.onlyEligible && home.regions.includes("apac")
          ? "&geo=apac"
          : ""
      return perTitle(titles, async (title) => {
        const tag = tokenize(title).join(" ")
        const data = await getJson<{ jobs?: JobicyJob[] }>(
          `https://jobicy.com/api/v2/remote-jobs?count=50&tag=${encodeURIComponent(tag)}${geo}`
        )
        return mapItems("jobicy", data.jobs ?? [], (j) => ({
          id: `jobicy:${j.id}`,
          source: "jobicy",
          title: htmlToText(j.jobTitle),
          company: j.companyName,
          location: j.jobGeo || "Remote",
          remote: true,
          url: j.url,
          description: htmlToText(j.jobDescription || j.jobExcerpt),
          tags: [
            ...(j.jobIndustry ?? []),
            ...(j.jobType ?? []),
            ...(j.jobLevel ? [j.jobLevel] : []),
          ].map(htmlToText),
          salary: money(j.annualSalaryMin, j.annualSalaryMax, j.salaryCurrency),
          postedAt: isoDate(j.pubDate),
        }))
      })
    },
  },
  remoteok: {
    fetch: ({ titles }) =>
      perTitle(titles, async (title) => {
        // Remote OK matches one tag and has no tag for many words ("frontend" returns nothing), so try each word. One
        // word ("full", "react") returns a hundred unrelated postings, so keep only those whose title matches.
        let jobs: RemoteOkJob[] = []
        for (const tag of titleWords(title)) {
          const data = await getJson<(RemoteOkJob | { legal: string })[]>(
            `https://remoteok.com/api?tag=${encodeURIComponent(tag)}`
          )
          jobs = data.filter(
            (j): j is RemoteOkJob =>
              "position" in j && matchesTitle(fixMojibake(j.position), [title])
          )
          if (jobs.length) break
        }
        return mapItems(
          "remoteok",
          jobs,
          (j) => ({
            id: `remoteok:${j.id}`,
            source: "remoteok",
            title: fixMojibake(j.position),
            company: fixMojibake(j.company),
            location: j.location || "Remote",
            remote: true,
            url: j.url,
            description: htmlToText(fixMojibake(j.description)),
            tags: j.tags ?? [],
            salary: money(j.salary_min, j.salary_max),
            postedAt: isoDate(j.date),
          })
        )
      }),
  },
  arbeitnow: {
    async fetch({ titles }) {
      const data = await getJson<{ data: ArbeitnowJob[] }>(
        "https://www.arbeitnow.com/api/job-board-api"
      )
      return mapItems(
        "arbeitnow",
        data.data.filter((j) => matchesTitle(j.title, titles)),
        (j) => ({
          id: `arbeitnow:${j.slug}`,
          source: "arbeitnow",
          title: j.title,
          company: j.company_name,
          location: j.location || (j.remote ? "Remote" : ""),
          remote: j.remote,
          url: j.url,
          description: htmlToText(j.description),
          tags: [...j.tags, ...j.job_types],
          salary: "",
          postedAt: isoDate(j.created_at),
        })
      )
    },
  },
  web: { fetch: searchWebForJobs },
  companies: { fetch: companyPostings },
}

export function describeSourceError(source: SourceId, error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  if (error instanceof WebSearchUnavailable) return message
  if (source === "web") return `Web search failed: ${message.slice(0, 140)}`
  if (/timeout|aborted/i.test(message))
    return "The board did not answer within 20 seconds."
  return message.slice(0, 160)
}

type RemotiveJob = {
  id: number
  url: string
  title: string
  company_name: string
  tags?: string[]
  publication_date: string
  candidate_required_location: string
  salary?: string
  description: string
}
type HimalayasJob = {
  title: string
  excerpt: string
  companyName: string
  minSalary?: number | null
  maxSalary?: number | null
  currency?: string
  seniority?: string | string[]
  locationRestrictions?: string[]
  categories?: string[]
  description: string
  pubDate: number
  applicationLink: string
  guid: string
}
type JobicyJob = {
  id: number
  url: string
  jobTitle: string
  companyName: string
  jobIndustry?: string[]
  jobType?: string[]
  jobGeo: string
  jobLevel?: string
  jobExcerpt: string
  jobDescription: string
  pubDate: string
  annualSalaryMin?: number
  annualSalaryMax?: number
  salaryCurrency?: string
}
type RemoteOkJob = {
  id: string
  date: string
  company: string
  position: string
  tags?: string[]
  description: string
  location: string
  salary_min?: number
  salary_max?: number
  url: string
}
type ArbeitnowJob = {
  slug: string
  company_name: string
  title: string
  description: string
  remote: boolean
  url: string
  tags: string[]
  job_types: string[]
  location: string
  created_at: number
}
