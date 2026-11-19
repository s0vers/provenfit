import { PlainError } from "@/lib/ai/plain"
import { decodeEntities, links } from "@/lib/web/html"
import { fetchHtml } from "@/lib/web/page"
import { readPage } from "@/lib/web/read"
import { allows, siteRules } from "@/lib/web/robots"

import { sitePostings } from "./site"
import type { Hosted, Listing, System } from "./systems"

const boardLinks: Record<Hosted, RegExp> = {
  greenhouse:
    /^https?:\/\/(?:job-)?boards\.greenhouse\.io\/(?:embed\/job_(?:board|app)(?:\/js)?\?(?:[^#]*&)?for=([^&#]+)|(?!embed\b)([^/?#]+))/i,
  lever: /^https?:\/\/jobs\.lever\.co\/([^/?#]+)/i,
  ashby: /^https?:\/\/jobs\.ashbyhq\.com\/([^/?#]+)/i,
}

const slugShape = /^[a-z0-9][a-z0-9 ._-]{0,79}$/i

export function boardFromLink(link: string): { system: Hosted; slug: string } | null {
  for (const system of Object.keys(boardLinks) as Hosted[]) {
    const match = link.trim().match(boardLinks[system])
    const raw = match?.[1] ?? match?.[2]
    if (!raw) continue
    try {
      const slug = decodeURIComponent(raw.replace(/\+/g, " ")).trim()
      if (slugShape.test(slug)) return { system, slug }
    } catch {}
  }
  return null
}

const postingIds: Record<Hosted, (url: URL) => string | undefined> = {
  greenhouse: (url) =>
    url.pathname.match(/\/jobs\/(\d+)/)?.[1] ??
    url.searchParams.get("token") ??
    url.searchParams.get("gh_jid") ??
    undefined,
  lever: (url) => url.pathname.split("/").filter(Boolean)[1],
  ashby: (url) => url.pathname.split("/").filter(Boolean)[1],
}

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

export function boardInPage(html: string) {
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
const careersPagesFollowed = 2

const site = (url: URL) => url.hostname.split(".").slice(-2).join(".")

function careersLinks(found: { url: URL; text: string }[], from: URL) {
  const scored = new Map<string, { url: URL; score: number }>()
  for (const { url, text } of found) {
    if (site(url) !== site(from) || url.href === from.href) continue
    const score =
      (careersPath.test(url.hostname + url.pathname) ? 2 : 0) + (careersWords.test(text) ? 1 : 0)
    if (score > (scored.get(url.href)?.score ?? 0)) scored.set(url.href, { url, score })
  }
  return [...scored.values()]
    .sort((a, b) => b.score - a.score || a.url.pathname.length - b.url.pathname.length)
    .map((link) => link.url)
}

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
    if (allowed.length === careersPagesFollowed) break
    if (allows(await siteRules(url.origin), url)) allowed.push(url)
  }
  return allowed
}

export class NotABoard extends PlainError {}

type FoundBoard = { system: System; slug: string; name?: string; listings?: Listing[] }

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
