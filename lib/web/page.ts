import { extractText } from "unpdf"

import { PlainError } from "@/lib/ai/plain"
import { linkKind } from "@/lib/settings/links"

import { PrivateAddressError, publicFetch } from "./public-fetch"

const browserHeaders = {
  "User-Agent": "Mozilla/5.0 (compatible; Provenfit/2.0; personal job search)",
  Accept: "text/html,application/xhtml+xml",
}
const timeoutMs = 20_000
const maxBytes = 10_000_000

export class PageError extends PlainError {
  status?: number
}

export class LinkedInProfile extends PageError {
  constructor() {
    super(
      'LinkedIn shows a profile only to people signed in, so Provenfit does not read it. On the profile, choose More, then "Save to PDF", and attach that PDF.',
    )
  }
}

const maxRedirects = 5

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

export function decodePage(bytes: Uint8Array, contentType: string | null) {
  const declared = contentType?.match(/charset\s*=\s*["']?([\w-]+)/i)?.[1]
  const head = new TextDecoder("latin1").decode(bytes.subarray(0, 2048))
  const inPage = head.match(/<meta[^<>]*charset\s*=\s*["']?([\w-]+)/i)?.[1]
  for (const encoding of [declared, inPage]) {
    if (!encoding) continue
    try {
      return new TextDecoder(encoding).decode(bytes)
    } catch {}
  }
  return new TextDecoder().decode(bytes)
}

const escaped = (text: string) =>
  text.replace(/[&<>]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[character]!)

const isPdf = (bytes: Uint8Array) =>
  new TextDecoder("latin1").decode(bytes.subarray(0, 1024)).includes("%PDF-")

async function pdfAsPage(bytes: Uint8Array) {
  const { text } = await extractText(bytes, { mergePages: true })
  const lines = (Array.isArray(text) ? text.join("\n") : text).split(/\n+/)
  return `<article>${lines.map((line) => `<p>${escaped(line)}</p>`).join("")}</article>`
}

export async function pageHtml(bytes: Uint8Array, contentType: string | null) {
  if (isPdf(bytes)) return pdfAsPage(bytes)
  if (/^(image|video|audio)\//i.test(contentType ?? ""))
    throw new PageError("That link is to a picture or a recording, not a page.")
  return decodePage(bytes, contentType)
}

export const withScheme = (link: string) =>
  /^[a-z][a-z\d+.-]*:\/\//i.test(link.trim()) ? link.trim() : `https://${link.trim()}`

export async function pageStatus(url: URL) {
  const response = await publicFetch(url, {
    headers: browserHeaders,
    redirect: "manual",
    signal: AbortSignal.timeout(timeoutMs),
  })
  await response.body?.cancel()
  return response.status
}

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
      response = await publicFetch(url, { headers: browserHeaders, signal, redirect: "manual" })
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
    return {
      url,
      html: await pageHtml(bytes, response.headers.get("content-type")),
    }
  } catch (error) {
    if (error instanceof PageError || error instanceof PrivateAddressError) throw error
    throw new PageError("The page could not be reached.", { cause: error })
  }
}
