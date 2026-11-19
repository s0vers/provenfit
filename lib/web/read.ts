import { pageText } from "./html"
import { linkKind } from "@/lib/settings/links"

import { fetchHtml, LinkedInProfile, PageError, withScheme } from "./page"
import { pageRenderer, RenderError, type RenderPage } from "./render"

// A page with less readable text than this is a shell that fills itself in with JavaScript.
const thinChars = 300
const readable = (html: string) => pageText(html, thinChars + 100).length >= thinChars

// A missing page is missing in a browser too. Any other refusal may be aimed at a client that is not a browser.
const gone = new Set([404, 410])

type ReadPage = { url: URL; html: string; rendered: boolean }

/**
 * The HTML of a public page as a person would see it. The page is downloaded first, which is quick and works
 * for most. When the site refuses the download, or serves a shell with nothing to read, the page is loaded in
 * the browser engine and read from there. `enough` says whether a download already holds what the caller came
 * for; left out, it is whether the page has text to read.
 */
export async function readPage(
  written: string,
  {
    enough = readable,
    render = pageRenderer(),
    download = fetchHtml,
  }: {
    enough?: (html: string, url: URL) => boolean
    render?: RenderPage | null
    download?: typeof fetchHtml
  } = {},
): Promise<ReadPage> {
  // The download and the browser read the same address, so the scheme is added once, here.
  const link = withScheme(written)
  if (linkKind(link) === "linkedin") throw new LinkedInProfile()
  let downloaded: { url: URL; html: string } | undefined
  let refusal: PageError | undefined
  try {
    downloaded = await download(link)
    if (enough(downloaded.html, downloaded.url)) return { ...downloaded, rendered: false }
  } catch (error) {
    // A link that is not public, not a link, to a page that is gone, or that forwards to a LinkedIn profile is
    // not tried in a browser either.
    if (
      !(error instanceof PageError) ||
      error instanceof LinkedInProfile ||
      !URL.canParse(link) ||
      gone.has(error.status ?? 0)
    )
      throw error
    if (!/^https?:$/.test(new URL(link).protocol)) throw error
    refusal = error
  }
  if (!render) {
    if (refusal) throw refusal
    return { ...downloaded!, rendered: false }
  }
  let rendered: { url: URL; html: string }
  try {
    rendered = await render(downloaded?.url ?? new URL(link))
  } catch (error) {
    // The browser did no better. What the download gave, or why it was refused, is the answer.
    if (downloaded) return { ...downloaded, rendered: false }
    throw error instanceof RenderError ? new PageError(error.message, { cause: refusal }) : refusal!
  }
  // The browser follows redirects, meta refreshes and scripts on its own, so where it ended is checked after.
  if (linkKind(rendered.url.href) === "linkedin") throw new LinkedInProfile()
  return { ...rendered, rendered: true }
}
