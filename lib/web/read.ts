import { pageText } from "./html"
import { linkKind } from "@/lib/settings/links"

import { fetchHtml, LinkedInProfile, PageError, withScheme } from "./page"
import { pageRenderer, RenderError, type RenderPage } from "./render"

const thinChars = 300
const readable = (html: string) => pageText(html, thinChars + 100).length >= thinChars

const gone = new Set([404, 410])

type ReadPage = { url: URL; html: string; rendered: boolean }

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
  const link = withScheme(written)
  if (linkKind(link) === "linkedin") throw new LinkedInProfile()
  let downloaded: { url: URL; html: string } | undefined
  let refusal: PageError | undefined
  try {
    downloaded = await download(link)
    if (enough(downloaded.html, downloaded.url)) return { ...downloaded, rendered: false }
  } catch (error) {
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
    if (downloaded) return { ...downloaded, rendered: false }
    throw error instanceof RenderError ? new PageError(error.message, { cause: refusal }) : refusal!
  }
  if (linkKind(rendered.url.href) === "linkedin") throw new LinkedInProfile()
  return { ...rendered, rendered: true }
}
