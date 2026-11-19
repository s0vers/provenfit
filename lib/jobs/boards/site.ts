import { links } from "@/lib/web/html"
import { readPage } from "@/lib/web/read"
import { allows, siteRules } from "@/lib/web/robots"

import { jobPostingFromJsonLd, jobPostingsFromJsonLd } from "../json-ld"
import type { PostingFields } from "../posting"
import type { Listing } from "./systems"

const maxPages = 40
const atOnce = 4

const jobPath =
  /\/(?:jobs?|careers?|positions?|openings?|roles?|vacanc(?:y|ies)|opportunit(?:y|ies))\/[^/]+/i
const tracking = /^(?:utm_|gh_src$|ref$|source$|lever-source)/i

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

async function postingAt(url: string) {
  const page = await readPage(url, { enough: declares }).catch(() => null)
  const found = page && jobPostingFromJsonLd(page.html, page.url)
  if (!found || found.closed || !found.posting.title || !found.posting.description) return null
  return found.posting
}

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
    if (!listings.length) break
  }
  return { company, listings }
}

export async function siteDescription(url: string) {
  const posting = await postingAt(url)
  if (!posting) throw new Error("No longer on the site")
  return posting.description
}
