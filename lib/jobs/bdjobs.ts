import "server-only"

import type { JobPosting } from "@/lib/domain"
import { getJson } from "@/lib/jobs/http"
import type { Liveness } from "@/lib/jobs/liveness"
import { isoDate, type PostingFields } from "@/lib/jobs/posting-fields"
import { hiresIn, inCountry, type RegionalBoard } from "@/lib/jobs/regional"
import { matchesTitle, titleWords } from "@/lib/jobs/search-plan"
import type { Search } from "@/lib/jobs/sources"
import { htmlToText } from "@/lib/text"

/**
 * BDJobs, Bangladesh's largest job board, through the JSON APIs its own site reads. Its robots.txt allows both API
 * hosts and disallows every page on bdjobs.com, so a posting is searched, read, and checked through the APIs only.
 */
const SEARCH = "https://api.bdjobs.com/Jobs/api/JobSearch/GetJobSearch"
const DETAILS =
  "https://gateway.bdjobs.com/jobapply/api/JobSubsystem/Job-Details"

/** Every posting hires in Bangladesh unless it names another country ("Samoa"). */
const COUNTRY = "BD"

/** A posting's page, as BDJobs links it now and as it linked it before. */
export const BDJOBS_LINK =
  /^https?:\/\/(?:(?:www\.)?bdjobs\.com\/h\/details\/|jobs\.bdjobs\.com\/jobdetails\.asp\?id=)(\d+)/i

const pageUrl = (id: string) => `https://bdjobs.com/h/details/${id}`

/**
 * Results come 50 to a page, best match first, and the keyword matches descriptions too, so a title stops at the
 * first page with no matching title.
 */
const MAX_PAGES = 3
/** Each posting's description is one more request, so a search reads at most this many. */
const MAX_DESCRIBED = 80
/** BDJobs publishes no rate limit; two requests at a time is what a person browsing it makes. */
const AT_ONCE = 2

const MINUTE = 60 * 1000
/** A search repeated within the half hour reads the same pages. */
const PAGE_TTL = 30 * MINUTE
/** A posting's text rarely changes once posted; the check that it is still open reads it again after ten minutes. */
const DETAILS_TTL = 12 * 60 * MINUTE
const RECHECK_TTL = 10 * MINUTE
const MAX_CACHED = 2000

const responses = new Map<string, { at: number; body: Promise<unknown> }>()

/** getJson, reusing an answer younger than `maxAge`. A failed request is forgotten, so the next search asks again. */
function cachedJson<T>(url: string, maxAge: number): Promise<T> {
  const hit = responses.get(url)
  if (hit && Date.now() - hit.at < maxAge) return hit.body as Promise<T>
  const body = getJson<T>(url)
  responses.delete(url)
  responses.set(url, { at: Date.now(), body })
  body.catch(() => {
    if (responses.get(url)?.body === body) responses.delete(url)
  })
  if (responses.size > MAX_CACHED)
    responses.delete(responses.keys().next().value!)
  return body
}

type Listing = {
  Jobid: string
  jobTitle: string
  companyName: string
  location?: string
  deadlineDB?: string
  publishDate?: string
}
type SearchPage = {
  data?: Listing[] | null
  premiumData?: Listing[] | null
  common?: { totalpages?: number } | null
}
type Details = {
  JobFound?: string
  Closed?: number
  CompnayName?: string
  JobTitle?: string
  PostedOn?: string
  DeadlineDB?: string
  Context?: string
  JobKeyPoints?: string
  JobDescription?: string
  JobNature?: string
  JobWorkPlace?: string
  experience?: string
  EducationRequirements?: string
  AdditionJobRequirements?: string
  SkillsRequired?: string
  SuggestedSkills?: string
  JobOtherBenifits?: string
  JobLocation?: string
  JobSalaryRangeText?: string
  ShowSalary?: string | number
}
type DetailsResponse = { data?: Details[] | null }

/** A deadline is the last day to apply, so a posting stays open through it. */
const pastDeadline = (deadline: string | undefined) =>
  Boolean(deadline) && Date.parse(deadline!) + 24 * 60 * MINUTE < Date.now()

export const bdjobsDetailsUrl = (id: string) =>
  `${DETAILS}?jobId=${encodeURIComponent(id)}&ln=1&IsCorporate=false`

/** The posting BDJobs still lists, or null when it has taken it down. */
export const listedDetails = ({ data }: DetailsResponse) => {
  const job = data?.[0]
  return job && job.JobFound === "True" && !job.Closed ? job : null
}

const details = (id: string, maxAge = DETAILS_TTL) =>
  cachedJson<DetailsResponse>(bdjobsDetailsUrl(id), maxAge).then(listedDetails)

const skills = (list: string | undefined) =>
  (list ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)

const section = (heading: string, html: string | undefined) => {
  const text = html ? htmlToText(html) : ""
  return text && heading ? `${heading}\n${text}` : text
}

/** A listed posting's fields, as the source and a pasted BDJobs link both read them. */
export function bdjobsFields(d: Details): PostingFields {
  const workplace = d.JobWorkPlace ?? ""
  const salary = d.JobSalaryRangeText?.trim() ?? ""
  return {
    title: d.JobTitle?.trim() ?? "",
    company: d.CompnayName?.trim() ?? "",
    // Most postings name only a city ("Dhaka").
    location: inCountry(COUNTRY, d.JobLocation ?? ""),
    remote: /\b(home|remote)\b/i.test(workplace),
    salary: Number(d.ShowSalary) && salary !== "Negotiable" ? salary : "",
    postedAt: isoDate(d.PostedOn),
    description: [
      section("", d.Context),
      section("", d.JobKeyPoints),
      section("", d.JobDescription),
      [
        d.JobNature && `Employment: ${d.JobNature}`,
        workplace && `Workplace: ${workplace}`,
        d.SkillsRequired && `Skills: ${d.SkillsRequired}`,
      ]
        .filter(Boolean)
        .join("\n"),
      section("Experience", d.experience),
      section("Education", d.EducationRequirements),
      section("Requirements", d.AdditionJobRequirements),
      section("Benefits", d.JobOtherBenifits),
    ]
      .filter(Boolean)
      .join("\n\n"),
  }
}

/** One title's listings whose title matches it, best match first. */
async function listings(title: string) {
  const found: Listing[] = []
  for (let pg = 1; pg <= MAX_PAGES; pg++) {
    const page = await cachedJson<SearchPage>(
      `${SEARCH}?rpp=50&isPro=0&ToggleJobs=true&isFresher=false&keyword=${encodeURIComponent(title)}&pg=${pg}`,
      PAGE_TTL
    )
    const wanted = (list: Listing[] | null | undefined) =>
      (list ?? []).filter((j) => matchesTitle(j.jobTitle, [title]))
    const matched = wanted(page.data)
    found.push(...wanted(page.premiumData), ...matched)
    if (!matched.length || pg >= (page.common?.totalpages ?? 1)) break
  }
  return found
}

/** Runs `each` over `items`, `AT_ONCE` at a time, keeping the order. */
async function inPairs<T, R>(items: T[], each: (item: T) => Promise<R>) {
  const settled: PromiseSettledResult<R>[] = []
  for (let i = 0; i < items.length; i += AT_ONCE)
    settled.push(
      ...(await Promise.allSettled(items.slice(i, i + AT_ONCE).map(each)))
    )
  return settled
}

/** The first failure, when every request failed; one title failing still leaves the others' postings. */
const settledFailure = (settled: PromiseSettledResult<unknown>[]) => {
  const failed = settled.find((r) => r.status === "rejected")
  return failed && settled.every((r) => r.status === "rejected")
    ? failed.reason
    : null
}

/**
 * Searches BDJobs for each title and reads the open postings whose title matches. With only eligible jobs shown, it
 * searches only for a candidate who lives in Bangladesh, since every posting there hires in Bangladesh.
 */
export async function bdjobsPostings({
  criteria,
  titles,
  home,
}: Search): Promise<JobPosting[]> {
  if (criteria.onlyEligible && !hiresIn(bdjobs, home)) return []
  const distinct = [
    ...new Map(titles.map((t) => [titleWords(t).sort().join(" "), t])).values(),
  ]
  const searched = await inPairs(distinct, listings)
  const failed = settledFailure(searched)
  if (failed) throw failed
  const byId = new Map<string, Listing>()
  for (const r of searched)
    if (r.status === "fulfilled")
      for (const job of r.value)
        if (!pastDeadline(job.deadlineDB) && !byId.has(job.Jobid))
          byId.set(job.Jobid, job)
  const chosen = [...byId.values()].slice(0, MAX_DESCRIBED)
  const read = await inPairs(chosen, (job) => details(job.Jobid))
  const out: JobPosting[] = []
  read.forEach((r, i) => {
    if (r.status !== "fulfilled" || !r.value) return
    const job = chosen[i]
    const fields = bdjobsFields(r.value)
    out.push({
      ...fields,
      id: `bdjobs:${job.Jobid}`,
      source: "bdjobs",
      title: fields.title || job.jobTitle.trim(),
      company: fields.company || job.companyName.trim(),
      url: pageUrl(job.Jobid),
      tags: [
        ...new Set([
          ...skills(r.value.SkillsRequired),
          ...skills(r.value.SuggestedSkills),
        ]),
      ],
      postedAt: isoDate(job.publishDate) || fields.postedAt,
    })
  })
  return out
}

/** Whether a BDJobs posting is still open, read from the API since robots.txt disallows the page. */
export async function bdjobsLiveness(id: string): Promise<Liveness> {
  try {
    const job = await details(id, RECHECK_TTL)
    if (!job) return { status: "closed", reason: "BDJobs no longer lists it" }
    if (pastDeadline(job.DeadlineDB))
      return { status: "closed", reason: "its deadline has passed" }
    return { status: "open", reason: "BDJobs lists it" }
  } catch (error) {
    return {
      status: "unknown",
      reason: error instanceof Error ? error.message : "request failed",
    }
  }
}

export const bdjobs: RegionalBoard = {
  name: "BDJobs",
  countries: [COUNTRY],
  link: BDJOBS_LINK,
  // robots.txt disallows the page, so a pasted link is read from the API its site reads.
  read: async (id, get) => {
    const job = listedDetails(await get.json(bdjobsDetailsUrl(id)))
    return job && bdjobsFields(job)
  },
  check: bdjobsLiveness,
}
