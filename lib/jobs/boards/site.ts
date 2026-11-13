import { links } from "@/lib/web/html"
import { readPage } from "@/lib/web/read"
import { allows, siteRules } from "@/lib/web/robots"

import { jobPostingFromJsonLd, jobPostingsFromJsonLd } from "../json-ld"
import type { PostingFields } from "../posting"
import type { Listing } from "./systems"

// A company's own careers page has no feed, so each job is a page to read. This many is a day's polite read of
// one site and more jobs than most companies that run their own careers page have open.
const maxPages = 40
// Pages read at a time, and the number tried before deciding that a site declares no postings at all.
const atOnce = 4

const jobPath =
  /\/(?:jobs?|careers?|positions?|openings?|roles?|vacanc(?:y|ies)|opportunit(?:y|ies))\/[^/]+/i
const tracking = /^(?:utm_|gh_src$|ref$|source$|lever-source)/i

/** A link without what only says where the visitor came from, so one page is read and stored once. */
export function samePage(url: URL) {
  const plain = new URL(url)
  plain.hash = ""
  for (const name of [...plain.searchParams.keys()])
    if (tracking.test(name)) plain.searchParams.delete(name)
  plain.pathname = plain.pathname.replace(/\/+$/, "") || "/"
  return plain.href
}

const listing = (url: string, posting: PostingFields): Listing => ({
  jobId: url,
  title: posting.title,
  location: posting.location,
  remote: posting.remote,
  url,
  postedAt: posting.postedAt,
  description: posting.description,
})

const declares = (html: string, at: URL) => jobPostingFromJsonLd(html, at) !== null

/** The open job a page declares in its structured data, or null when it declares none or cannot be read. */
async function postingAt(url: string) {
  const page = await readPage(url, { enough: declares }).catch(() => null)
  const found = page && jobPostingFromJsonLd(page.html, page.url)
  if (!found || found.closed || !found.posting.title || !found.posting.description) return null
  return found.posting
}

/** The pages a careers page links to that look like one job each, on the same site and allowed by its rules. */
async function jobLinks(careers: { url: URL; html: string }) {
  const rules = await siteRules(careers.url.origin)
  const own = samePage(careers.url)
  const under = `${new URL(own).pathname.replace(/\/$/, "")}/`
  const found = new Set<string>()
  for (const { url } of links(careers.html, careers.url)) {
    if (url.hostname !== careers.url.hostname) continue
    const deeper = under !== "/" && url.pathname.startsWith(under)
    if (!deeper && !jobPath.test(url.pathname)) continue
    if (samePage(url) !== own && allows(rules, url)) found.add(samePage(url))
  }
  return [...found].slice(0, maxPages)
}

/**
 * The jobs a company lists on its own careers page, read from the JobPosting data that careers pages publish
 * for search engines. A page that declares several jobs is the list; otherwise each page it links to is read
 * for the one job it declares. No model is asked.
 */
export async function sitePostings(careers: { url: URL; html: string }) {
  const onPage = jobPostingsFromJsonLd(careers.html, careers.url).filter(
    (job) => job.posting.title && job.posting.description,
  )
  if (onPage.length > 1)
    return {
      company: onPage[0].posting.company,
      listings: onPage.map((job) => listing(samePage(new URL(job.url)), job.posting)),
    }
  const pages = await jobLinks(careers)
  const listings: Listing[] = []
  let company = ""
  for (let from = 0; from < pages.length; from += atOnce) {
    const batch = pages.slice(from, from + atOnce)
    const read = await Promise.all(batch.map(postingAt))
    read.forEach((posting, index) => {
      if (!posting) return
      company ||= posting.company
      listings.push(listing(batch[index], posting))
    })
    // A site whose first pages declare nothing declares nothing on the rest either.
    if (!listings.length) break
  }
  return { company, listings }
}

/** The description of one job on a company's own site, read again from its page. */
export async function siteDescription(url: string) {
  const posting = await postingAt(url)
  if (!posting) throw new Error("No longer on the site")
  return posting.description
}
