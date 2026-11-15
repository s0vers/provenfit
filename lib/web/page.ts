import { extractText } from "unpdf"

import { PlainError } from "@/lib/ai/plain"
import { linkKind } from "@/lib/settings/links"

import { PrivateAddressError, publicFetch } from "./public-fetch"

// A browser-like agent: many career sites answer an unknown client with an empty shell or a block page.
const headers = {
  "User-Agent": "Mozilla/5.0 (compatible; Provenfit/2.0; personal job search)",
  Accept: "text/html,application/xhtml+xml",
}
const timeoutMs = 20_000
// A posting page is rarely over a few hundred kilobytes, but a company's home or careers page that carries its
// whole site's data inline runs to several megabytes. Past this, a download is not a page.
const maxBytes = 10_000_000

export class PageError extends PlainError {
  /** The status the site answered with, when it answered at all. */
  status?: number
}

/**
 * A LinkedIn profile, which is never fetched: LinkedIn shows one only to people signed in, and its public pages
 * list other people, whose details would become the user's facts. The PDF LinkedIn makes is read instead.
 */
export class LinkedInProfile extends PageError {
  constructor() {
    super(
      'LinkedIn shows a profile only to people signed in, so Provenfit does not read it. On the profile, choose More, then "Save to PDF", and attach that PDF.',
    )
  }
}

// A redirect is followed here, one hop at a time, so each address is checked before it is asked for.
const maxRedirects = 5

/**
 * A link to a Google document, as the address that serves its content. A share link opens the editor, which is
 * an application and not a page; the export address serves what the document says. A document published to
 * the web already is a page and is left alone.
 */
export function readableAddress(url: URL): URL {
  if (url.hostname !== "docs.google.com" && url.hostname !== "drive.google.com") return url
  const [, kind, id] =
    url.pathname.match(/^\/(document|presentation|spreadsheets|file)\/d\/([^/]+)/) ?? []
  if (!id || id === "e") return url
  if (kind === "document" || kind === "presentation")
    return new URL(`https://docs.google.com/${kind}/d/${id}/export?format=html`)
  if (kind === "spreadsheets") {
    const tab = url.searchParams.get("gid") ?? url.hash.match(/gid=(\d+)/)?.[1]
    return new URL(
      `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:html${tab ? `&gid=${tab}` : ""}`,
    )
  }
  return new URL(`https://drive.google.com/uc?export=download&id=${id}`)
}

/**
 * The text of a page's bytes. The server's stated encoding is tried first, then the one the page declares in
 * its own markup, then UTF-8. Older career sites still serve Windows-1252 and the like, which read as UTF-8
 * turns every accent into a question mark.
 */
export function decodePage(bytes: Uint8Array, contentType: string | null) {
  const declared = contentType?.match(/charset\s*=\s*["']?([\w-]+)/i)?.[1]
  // The declaration is ASCII in every encoding a page is likely to use, so it can be found before decoding.
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 2048))
  const inPage = head.match(/<meta[^<>]*charset\s*=\s*["']?([\w-]+)/i)?.[1]
  for (const encoding of [declared, inPage]) {
    if (!encoding) continue
    try {
      return new TextDecoder(encoding).decode(bytes)
    } catch {
      // Not an encoding this machine knows; the next one is tried.
    }
  }
  return new TextDecoder().decode(bytes)
}

const escaped = (text: string) =>
  text.replace(/[&<>]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[character]!)

// Every PDF starts with this, wherever its link ends and whatever the server calls it.
const isPdf = (bytes: Uint8Array) =>
  new TextDecoder("latin1").decode(bytes.subarray(0, 1024)).includes("%PDF-")

/** A PDF's text as a simple page, one paragraph per line, so a posting shared as a PDF reads like any other. */
async function pdfAsPage(bytes: Uint8Array) {
  const { text } = await extractText(bytes, { mergePages: true })
  const lines = (Array.isArray(text) ? text.join("\n") : text).split(/\n+/)
  return `<article>${lines.map((line) => `<p>${escaped(line)}</p>`).join("")}</article>`
}

/**
 * What was downloaded, as HTML to read. A PDF is recognised by how it starts, not by its link or by what the
 * server calls it, and becomes a simple page of its text.
 */
export async function pageHtml(bytes: Uint8Array, contentType: string | null) {
  if (isPdf(bytes)) return pdfAsPage(bytes)
  if (/^(image|video|audio)\//i.test(contentType ?? ""))
    throw new PageError("That link is to a picture or a recording, not a page.")
  return decodePage(bytes, contentType)
}

/**
 * An address as people write it, such as `github.com/you`, with the `https://` a request needs. An address that
 * already names its scheme, of any kind, is left alone, so a refusal of `ftp:` still says why.
 */
export const withScheme = (link: string) =>
  /^[a-z][a-z\d+.-]*:\/\//i.test(link.trim()) ? link.trim() : `https://${link.trim()}`

/** The HTML of a public page, downloaded as it is served. Throws PageError with a message the user can act on. */
export async function fetchHtml(written: string): Promise<{ url: URL; html: string }> {
  const link = withScheme(written)
  if (!URL.canParse(link)) throw new PageError("That is not a link.")
  let url = readableAddress(new URL(link))
  try {
    const signal = AbortSignal.timeout(timeoutMs)
    let response
    for (let hop = 0; ; hop++) {
      if (url.protocol !== "http:" && url.protocol !== "https:")
        throw new PageError("Only http and https links can be read.")
      if (linkKind(url.href) === "linkedin") throw new LinkedInProfile()
      response = await publicFetch(url, { headers, signal, redirect: "manual" })
      const next = response.headers.get("location")
      if (response.status < 300 || response.status > 399 || !next) break
      if (hop === maxRedirects) throw new PageError("The page sent the request on too many times.")
      await response.body?.cancel()
      url = new URL(next, url)
    }
    if (!response.ok) {
      const refused = new PageError(`The page answered ${response.status}.`)
      refused.status = response.status
      throw refused
    }
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (bytes.byteLength > maxBytes) throw new PageError("The page is too large to read.")
    // The final address, after redirects, is the one a posting's own link is compared with.
    return {
      url,
      html: await pageHtml(bytes, response.headers.get("content-type")),
    }
  } catch (error) {
    if (error instanceof PageError || error instanceof PrivateAddressError) throw error
    throw new PageError("The page could not be reached.", { cause: error })
  }
}
