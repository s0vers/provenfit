import "server-only"

import { countryCode } from "@/lib/eligibility"
import type { JobPosting } from "@/lib/domain"
import { cachedJson } from "@/lib/jobs/http"
import type { Liveness } from "@/lib/jobs/liveness"
import { isoDate } from "@/lib/jobs/posting-fields"
import { inCountry, type RegionalBoard } from "@/lib/jobs/regional"
import { matchesTitle, titleWords } from "@/lib/jobs/search-plan"
import type { Search } from "@/lib/jobs/sources"
import { withTask } from "@/lib/tasks"
import { htmlToText } from "@/lib/text"

/**
 * Adzuna, a job search engine with an official API, searched in the candidate's country with the key they register
 * for themselves. Its terms: https://developer.adzuna.com/docs/terms_of_service
 */
const API = "https://api.adzuna.com/v1/api/jobs"

/**
 * The countries the search endpoint takes, each with the currency its salaries are in. The list is the `country`
 * enum in the spec behind https://developer.adzuna.com/activedocs (/swagger/spec/test2.json), read in October 2026.
 */
const CURRENCIES: Record<string, string> = {
  GB: "GBP",
  US: "USD",
  AT: "EUR",
  AU: "AUD",
  BE: "EUR",
  BR: "BRL",
  CA: "CAD",
  CH: "CHF",
  DE: "EUR",
  ES: "EUR",
  FR: "EUR",
  IN: "INR",
  IT: "EUR",
  MX: "MXN",
  NL: "EUR",
  NZ: "NZD",
  PL: "PLN",
  SG: "SGD",
  ZA: "ZAR",
}

/** An ad's page on a local Adzuna site, as its `redirect_url` links it ("adzuna.co.uk/jobs/land/ad/129698749?v=…"). */
export const ADZUNA_LINK =
  /^https?:\/\/(?:www\.)?adzuna\.(?:[a-z]{2}|com|com\.[a-z]{2}|co\.[a-z]{2})\/jobs\/(?:land\/ad|details)\/(\d+)/i

const ADZUNA_HOST = /^(?:www\.)?adzuna\.[a-z.]+$/i

/** The search is relevance-first, so a title's later pages match it less; two pages of 50 cover what it finds. */
const PER_PAGE = 50
const MAX_PAGES = 2
/** Adzuna keeps ads listed for weeks after many have been filled. */
const MAX_DAYS_OLD = 30
/** Adzuna's default radius around `where` is 5 km, smaller than a commute. */
const DISTANCE_KM = 30
/** A search repeated within the half hour reads the same pages, which spares the key's daily calls. */
const PAGE_TTL = 30 * 60 * 1000
const CHECK_TIMEOUT_MS = 12_000

/** The candidate's own key, or null while either half is unset, which leaves Adzuna unsearched. */
export function adzunaKey() {
  const id = process.env.ADZUNA_APP_ID?.trim()
  const key = process.env.ADZUNA_APP_KEY?.trim()
  return id && key ? { id, key } : null
}

type Ad = {
  id: string
  title: string
  description: string
  created: string
  redirect_url?: string
  location?: { display_name?: string; area?: string[] }
  company?: { display_name?: string }
  category?: { label?: string; tag?: string }
  salary_min?: number
  salary_max?: number
  salary_is_predicted?: string | number
  contract_time?: "full_time" | "part_time"
  contract_type?: "permanent" | "contract"
}
type SearchResults = { count?: number; results?: Ad[] }

/** Adzuna answers 401 or 410 to a key it does not know. */
class AdzunaKeyRefused extends Error {}

/** An ad's place, naming its country so the eligibility check can read it. */
export function adzunaLocation(code: string, ad: Pick<Ad, "location">) {
  // "area" runs from the country down ("UK", "South East England", "Buckinghamshire", "Marlow").
  const area = ad.location?.area ?? []
  const named =
    ad.location?.display_name?.trim() || area.slice(1).reverse().join(", ")
  return inCountry(code, named)
}

const salary = (code: string, ad: Ad) => {
  // A predicted salary is Adzuna Jobsworth's estimate, which its terms label differently, so only stated ones show.
  if (Number(ad.salary_is_predicted) === 1) return ""
  const range = [...new Set([ad.salary_min, ad.salary_max])].filter(
    (n): n is number => Boolean(n)
  )
  return range.length
    ? `${CURRENCIES[code]} ${range.map((n) => Math.round(n).toLocaleString("en-US")).join(" to ")}`
    : ""
}

const HOURS = { full_time: "Full time", part_time: "Part time" }
const TERMS = { permanent: "Permanent", contract: "Contract" }
const REMOTE = /\b(remote|work from home|home[- ]based)\b/i

/** One ad as a posting; the description is the 500-character snippet the search returns. */
export function adzunaPosting(code: string, ad: Ad): JobPosting {
  const title = htmlToText(ad.title)
  // Snippets drop the semicolon from &nbsp, as the docs' example shows ("The&nbspSenior").
  const description = htmlToText(ad.description.replace(/&nbsp(?!;)/g, " "))
  return {
    id: `adzuna:${ad.id}`,
    source: "adzuna",
    title,
    company: ad.company?.display_name?.trim() ?? "",
    location: adzunaLocation(code, ad),
    remote: REMOTE.test(`${title} ${description}`),
    // The terms send applicants through the redirect link.
    url: ad.redirect_url ?? "",
    description,
    tags: [
      ad.category?.label,
      ad.contract_time && HOURS[ad.contract_time],
      ad.contract_type && TERMS[ad.contract_type],
    ].filter((t): t is string => Boolean(t)),
    salary: salary(code, ad),
    postedAt: isoDate(ad.created),
  }
}

/** Where the search is centred, unless it names no place a map could find. */
const placeOf = (location: string) => {
  const where = location.trim()
  return where && !/^(remote|anywhere|worldwide)$/i.test(where) ? where : ""
}

async function page(
  code: string,
  title: string,
  where: string,
  n: number,
  { id, key }: { id: string; key: string }
) {
  const query = new URLSearchParams({
    app_id: id,
    app_key: key,
    results_per_page: String(PER_PAGE),
    what: title,
    max_days_old: String(MAX_DAYS_OLD),
    "content-type": "application/json",
  })
  if (where) {
    query.set("where", where)
    query.set("distance", String(DISTANCE_KM))
  }
  try {
    return await cachedJson<SearchResults>(
      `${API}/${code.toLowerCase()}/search/${n}?${query}`,
      PAGE_TTL
    )
  } catch (error) {
    if (error instanceof Error && /^HTTP (401|403|410)$/.test(error.message))
      throw new AdzunaKeyRefused(
        "Adzuna turned down the key in ADZUNA_APP_ID and ADZUNA_APP_KEY."
      )
    throw error
  }
}

/** One title's ads whose title matches it, reading the next page only while the last one held a match. */
async function ads(
  code: string,
  title: string,
  where: string,
  key: { id: string; key: string }
) {
  const found: Ad[] = []
  for (let n = 1; n <= MAX_PAGES; n++) {
    const { results = [], count = 0 } = await page(code, title, where, n, key)
    const matched = results.filter((ad) =>
      matchesTitle(htmlToText(ad.title), [title])
    )
    found.push(...matched)
    if (!matched.length || n * PER_PAGE >= count) break
  }
  return found
}

/**
 * Searches Adzuna in the candidate's country for each title, when they have set a key and live in a country Adzuna
 * covers. Its API takes one country per search, and only the candidate's own is searched.
 */
export async function adzunaPostings({
  criteria,
  titles,
  home,
}: Search): Promise<JobPosting[]> {
  const key = adzunaKey()
  const code = home && countryCode(home.country)
  if (!key || !code || !CURRENCIES[code]) return []
  const where = placeOf(criteria.location)
  const distinct = [
    ...new Map(titles.map((t) => [titleWords(t).sort().join(" "), t])).values(),
  ]
  const byId = new Map<string, JobPosting>()
  let failure: unknown = null
  // The free key's limits are shown only in its account, so titles are searched one at a time.
  for (const title of distinct) {
    try {
      for (const ad of await ads(code, title, where, key))
        if (ad.redirect_url && !byId.has(ad.id))
          byId.set(ad.id, adzunaPosting(code, ad))
    } catch (error) {
      // A refused key fails every title the same way.
      if (error instanceof AdzunaKeyRefused) throw error
      failure ??= error
    }
  }
  if (failure && !byId.size) throw failure
  return [...byId.values()]
}

/**
 * Whether Adzuna still sends applicants on from an ad's link. Its redirect is asked once without being followed, so
 * the employer's page is never read: a redirect off Adzuna means the ad is live, and a 404, a 410 or a redirect back
 * to a shorter Adzuna path means it has gone.
 */
export async function adzunaLiveness(url: string): Promise<Liveness> {
  try {
    const response = await fetch(url, {
      method: "HEAD",
      redirect: "manual",
      headers: { "User-Agent": "Provenfit/1.0 (personal job matcher)" },
      signal: withTask(AbortSignal.timeout(CHECK_TIMEOUT_MS)),
    })
    const { status } = response
    if (status === 404 || status === 410)
      return { status: "closed", reason: "Adzuna no longer lists it" }
    if (status >= 300 && status < 400) {
      const location = response.headers.get("location")
      if (!location)
        return {
          status: "unknown",
          reason: `HTTP ${status} without a location`,
        }
      const from = new URL(url)
      const to = new URL(location, from)
      if (!ADZUNA_HOST.test(to.host))
        return { status: "open", reason: "Adzuna sends applicants on" }
      const depth = (u: URL) => u.pathname.split("/").filter(Boolean).length
      return depth(to) < depth(from)
        ? { status: "closed", reason: `Adzuna redirects to ${to.pathname}` }
        : { status: "open", reason: "Adzuna lists it" }
    }
    return response.ok
      ? { status: "open", reason: "Adzuna lists it" }
      : { status: "unknown", reason: `HTTP ${status}` }
  } catch (error) {
    return {
      status: "unknown",
      reason: error instanceof Error ? error.message : "request failed",
    }
  }
}

export const adzuna: RegionalBoard = {
  name: "Adzuna",
  countries: Object.keys(CURRENCIES),
  link: ADZUNA_LINK,
  // The API has no documented lookup of one ad, so a pasted Adzuna link is read from the page it leads to.
  check: (_id, url) => adzunaLiveness(url),
}
