import { PlainError } from "@/lib/ai/plain"
import { decodeEntities, links } from "@/lib/web/html"
import { fetchHtml } from "@/lib/web/page"
import { readPage } from "@/lib/web/read"
import { allows, siteRules } from "@/lib/web/robots"

import { sitePostings } from "./site"
import type { Hosted, Listing, System } from "./systems"

// An embedded Greenhouse board names its board in `for`; any other board link starts with it.
const boardLinks: Record<Hosted, RegExp> = {
  greenhouse:
    /^https?:\/\/(?:job-)?boards\.greenhouse\.io\/(?:embed\/job_(?:board|app)(?:\/js)?\?(?:[^#]*&)?for=([^&#]+)|(?!embed\b)([^/?#]+))/i,
  lever: /^https?:\/\/jobs\.lever\.co\/([^/?#]+)/i,
  ashby: /^https?:\/\/jobs\.ashbyhq\.com\/([^/?#]+)/i,
}

// Ashby boards are named, so a slug may hold spaces; anything else outside this set is not a board.
const slugShape = /^[a-z0-9][a-z0-9 ._-]{0,79}$/i

/** The board a careers link or a posting link belongs to, or null when it is not on a system Provenfit reads. */
export function boardFromLink(link: string): { system: Hosted; slug: string } | null {
  for (const system of Object.keys(boardLinks) as Hosted[]) {
    const match = link.trim().match(boardLinks[system])
    const raw = match?.[1] ?? match?.[2]
    if (!raw) continue
    try {
      const slug = decodeURIComponent(raw.replace(/\+/g, " ")).trim()
      if (slugShape.test(slug)) return { system, slug }
    } catch {
      // A badly escaped link is not a board.
    }
  }
  return null
}

// Where each system writes a posting's own id in a link to it: after the board on Lever and Ashby, before an
// /apply or /application page; after /jobs/ on Greenhouse, or in an embedded board's token.
const postingIds: Record<Hosted, (url: URL) => string | undefined> = {
  greenhouse: (url) =>
    url.pathname.match(/\/jobs\/(\d+)/)?.[1] ??
    url.searchParams.get("token") ??
    url.searchParams.get("gh_jid") ??
    undefined,
  lever: (url) => url.pathname.split("/").filter(Boolean)[1],
  ashby: (url) => url.pathname.split("/").filter(Boolean)[1],
}

/**
 * The key a hosted board's posting is stored under ("greenhouse:stripe:4012"), from a link to it, so a link to a
 * posting a search already found is known before its page is read. Null when the link is not to one posting.
 */
export function postingKeyFromLink(link: string) {
  const board = boardFromLink(link)
  if (!board) return null
  try {
    const id = postingIds[board.system](new URL(link.trim()))
    return id ? `${board.system}:${board.slug}:${decodeURIComponent(id)}` : null
  } catch {
    return null
  }
}

const boardAddress =
  /https?:\/\/(?:(?:job-)?boards\.greenhouse\.io|jobs\.lever\.co|jobs\.ashbyhq\.com)\/[^\s"'<>\\)]+/gi

/**
 * The hosted board a careers page uses, found wherever the page writes its address: a link to it, the frame it
 * is embedded in, or the script that draws it.
 */
export function boardInPage(html: string) {
  // Addresses inside a page's JSON are written with escaped slashes.
  for (const [address] of html.replace(/\\\//g, "/").matchAll(boardAddress)) {
    const board = boardFromLink(decodeEntities(address))
    if (board) return board
  }
  return null
}

const careersPath =
  /(?:^|[/._-])(?:careers?|jobs?|join-?us|work-?with-?us|open-?(?:positions|roles)|vacancies|hiring|openings)(?:$|[/._-])/i
const careersWords =
  /\b(?:careers?|jobs|join us|work with us|open (?:positions|roles)|we(?:'|’)re hiring|vacancies)\b/i
// Careers pages followed from one address. The first is nearly always the one; a second covers a site whose
// "Careers" link is a page about working there with the list a link further on.
const followed = 2

// The name a company's sites share, so its careers site on another subdomain counts as its own.
const site = (url: URL) => url.hostname.split(".").slice(-2).join(".")

/** The links most likely to be a site's careers page, best first: named so in the address, then in its words. */
function careersLinks(found: { url: URL; text: string }[], from: URL) {
  const scored = new Map<string, { url: URL; score: number }>()
  for (const { url, text } of found) {
    if (site(url) !== site(from) || url.href === from.href) continue
    const score =
      (careersPath.test(url.hostname + url.pathname) ? 2 : 0) + (careersWords.test(text) ? 1 : 0)
    if (score > (scored.get(url.href)?.score ?? 0)) scored.set(url.href, { url, score })
  }
  // Of two equally likely links the shorter is the list and the longer a page under it.
  return [...scored.values()]
    .sort((a, b) => b.score - a.score || a.url.pathname.length - b.url.pathname.length)
    .map((link) => link.url)
}

/** The pages a site's sitemap lists, for a site whose home page links to no careers page. */
async function sitemapLinks(page: URL) {
  const { sitemaps } = await siteRules(page.origin)
  const sitemap = await fetchHtml(sitemaps[0] ?? new URL("/sitemap.xml", page).href).catch(
    () => null,
  )
  if (!sitemap) return []
  return [...sitemap.html.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)]
    .map(([, address]) => decodeEntities(address))
    .filter((address) => URL.canParse(address) && !address.endsWith(".xml"))
    .map((address) => ({ url: new URL(address), text: "" }))
}

async function careersPages(page: { url: URL; html: string }) {
  let likely = careersLinks(links(page.html, page.url), page.url)
  if (!likely.length) likely = careersLinks(await sitemapLinks(page.url), page.url)
  const allowed: URL[] = []
  for (const url of likely) {
    if (allowed.length === followed) break
    // The address the user gave is read because they asked; a page Provenfit picks obeys the site's rules.
    if (allows(await siteRules(url.origin), url)) allowed.push(url)
  }
  return allowed
}

export class NotABoard extends PlainError {}

type FoundBoard = { system: System; slug: string; name?: string; listings?: Listing[] }

/**
 * The job board behind any address of a company: a board link itself, a careers page, or the company's home
 * page. The page is read for the hosted board it uses; failing that, its careers pages are found and read the
 * same way; failing that, the careers page that declares its own jobs becomes a board of its own.
 */
export async function findBoard(link: string): Promise<FoundBoard> {
  const address = /^https?:\/\//i.test(link.trim()) ? link.trim() : `https://${link.trim()}`
  const direct = boardFromLink(address)
  if (direct) return direct

  const given = await readPage(address)
  const hosted = boardInPage(given.html)
  if (hosted) return hosted

  const careers: { url: URL; html: string }[] = []
  for (const url of await careersPages(given)) {
    const page = await readPage(url.href).catch(() => null)
    if (!page) continue
    const board = boardInPage(page.html)
    if (board) return board
    careers.push(page)
  }

  for (const page of [...careers, given]) {
    const { company, listings } = await sitePostings(page)
    if (listings.length)
      return {
        system: "site",
        slug: page.url.href,
        name: company || page.url.hostname.replace(/^www\./, ""),
        listings,
      }
  }
  throw new NotABoard("No job board or job postings were found at that address.")
}
