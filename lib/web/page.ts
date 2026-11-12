import { PrivateAddressError, publicFetch } from "./public-fetch"

// A browser-like agent: many career sites answer an unknown client with an empty shell or a block page.
const headers = {
  "User-Agent": "Mozilla/5.0 (compatible; Provenfit/2.0; personal job search)",
  Accept: "text/html,application/xhtml+xml",
}
const timeoutMs = 20_000
// A posting page is rarely over a few hundred kilobytes; this stops a huge download from filling memory.
const maxBytes = 3_000_000

export class PageError extends Error {
  /** The status the site answered with, when it answered at all. */
  status?: number
}

/** The HTML of a public page, downloaded as it is served. Throws PageError with a message the user can act on. */
export async function fetchHtml(link: string): Promise<{ url: URL; html: string }> {
  if (!URL.canParse(link)) throw new PageError("That is not a link.")
  const url = new URL(link)
  if (url.protocol !== "http:" && url.protocol !== "https:")
    throw new PageError("Only http and https links can be read.")
  try {
    const response = await publicFetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) })
    if (!response.ok) {
      const refused = new PageError(`The page answered ${response.status}.`)
      refused.status = response.status
      throw refused
    }
    const bytes = await response.arrayBuffer()
    if (bytes.byteLength > maxBytes) throw new PageError("The page is too large to read.")
    // The final address, after redirects, is the one a posting's own link is compared with.
    return { url: new URL(response.url || url), html: new TextDecoder().decode(bytes) }
  } catch (error) {
    if (error instanceof PageError || error instanceof PrivateAddressError) throw error
    throw new PageError("The page could not be reached.", { cause: error })
  }
}
