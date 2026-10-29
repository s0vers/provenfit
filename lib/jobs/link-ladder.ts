import "server-only"

import { BoardMiss, boardFor } from "@/lib/jobs/boards"
import { jobPostingFromJsonLd } from "@/lib/jobs/json-ld"
import { HEADERS, TIMEOUT_MS } from "@/lib/jobs/liveness"
import {
  isComplete,
  MIN_DESCRIPTION,
  postingText,
  type PostingFields,
} from "@/lib/jobs/posting-fields"
import {
  PrivateAddressError,
  publicFetch,
  type PublicResponse,
} from "@/lib/jobs/public-fetch"
import { pageRenderer, RenderError, type RenderPage } from "@/lib/jobs/render"
import { withTask } from "@/lib/tasks"
import { pageText } from "@/lib/text"

const PAGE_LIMIT = 30_000
const BODY_LIMIT = 2_000_000
const MAX_HOPS = 4

/**
 * What a rung read. posting is set when a board API or the page's JSON-LD stated the fields; text is what the
 * extraction model reads when they are not all there.
 */
export type LinkRead = {
  rung: string
  posting: PostingFields | null
  text: string
}

export type Attempt = { rung: string; reason: string }

export const unreadableMessage = (attempts: Attempt[]) =>
  [
    "Provenfit could not read that posting.",
    ...attempts.map((a) => `${a.rung}: ${a.reason}.`),
    "Paste the posting's text instead.",
  ].join("\n")

/** Every rung failed. The message names each rung that was tried and why it failed. */
export class UnreadableLink extends Error {
  attempts: Attempt[]
  constructor(attempts: Attempt[]) {
    super(unreadableMessage(attempts))
    this.attempts = attempts
  }
}

/** AWS WAF and Cloudflare name the challenge they served, which a script cannot pass, in these headers. */
const challenged = (response: PublicResponse) =>
  Boolean(
    response.headers.get("x-amzn-waf-action") ??
    response.headers.get("cf-mitigated")
  )

class HttpStatus extends Error {
  constructor(response: PublicResponse) {
    const { status } = response
    super(
      challenged(response)
        ? `HTTP ${status}, the site asks scripts to solve a captcha`
        : status === 404 || status === 410
          ? `HTTP ${status}, nothing at that link`
          : [401, 403, 429, 999].includes(status)
            ? `HTTP ${status}, the site turns scripts away`
            : `HTTP ${status}`
    )
  }
}

/** A short reason for a failed request, in words a candidate can act on. */
function reason(error: unknown) {
  if (error instanceof HttpStatus || error instanceof BoardMiss)
    return error.message
  const e = error as {
    name?: string
    code?: string
    cause?: { code?: string }
  }
  if (e?.name === "TimeoutError" || e?.name === "AbortError")
    return `no answer within ${TIMEOUT_MS / 1000} seconds`
  const code = e?.cause?.code ?? e?.code
  if (code === "ENOTFOUND") return "no site at that address"
  if (code) return `could not connect (${code})`
  // Anything else, such as a board answering 200 with an HTML page, is not a posting.
  return "it did not answer with posting data"
}

/** Reads at most BODY_LIMIT bytes, decoded with the charset the page declares, so a windows-1252 page is not garbled. */
async function readBody(response: PublicResponse) {
  const reader = response.body?.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  while (reader && size < BODY_LIMIT) {
    const { value, done } = await reader.read()
    if (done) break
    chunks.push(value)
    size += value.length
  }
  await reader?.cancel().catch(() => undefined)
  const bytes = Buffer.concat(chunks).subarray(0, BODY_LIMIT)
  const head = bytes.subarray(0, 2048).toString("latin1")
  const charset =
    response.headers
      .get("content-type")
      ?.match(/charset=["']?([\w-]+)/i)?.[1] ??
    head.match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1] ??
    "utf-8"
  try {
    return new TextDecoder(charset).decode(bytes)
  } catch {
    return new TextDecoder().decode(bytes)
  }
}

const request = (url: URL, accept: string) =>
  publicFetch(url, {
    headers: { ...HEADERS, Accept: accept },
    redirect: "manual",
    signal: withTask(AbortSignal.timeout(TIMEOUT_MS)),
  })

async function json<T>(url: string): Promise<T> {
  const response = await request(new URL(url), "application/json")
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    throw new HttpStatus(response)
  }
  return (await response.json()) as T
}

export type Page = { url: URL; html: string } | { reason: string }

/** Redirects are followed by hand so every hop is checked, not only the link you pasted. */
async function fetchPage(url: URL): Promise<Page> {
  let current = url
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    let response: PublicResponse
    try {
      response = await request(current, HEADERS.Accept)
    } catch (error) {
      if (error instanceof PrivateAddressError) throw error
      return { reason: reason(error) }
    }
    const location =
      response.status >= 300 && response.status < 400
        ? response.headers.get("location")
        : null
    if (location) {
      await response.body?.cancel().catch(() => undefined)
      if (!URL.canParse(location, current))
        return { reason: "it redirected to a link that is not valid" }
      current = new URL(location, current)
      continue
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined)
      return { reason: reason(new HttpStatus(response)) }
    }
    return { url: current, html: await readBody(response) }
  }
  return { reason: `it redirected more than ${MAX_HOPS} times` }
}

/** A stated posting, its description held to the limit the page text has, so one huge posting cannot fill a prompt. */
function stated(rung: string, posting: PostingFields): LinkRead {
  const capped = {
    ...posting,
    description: posting.description.slice(0, PAGE_LIMIT),
  }
  return { rung, posting: capped, text: postingText(capped) }
}

/**
 * JSON-LD that states the whole posting, else the page's text when there is enough of it to be a posting. A
 * posting whose validThrough has passed goes to the model as text, which can tell whether it is still a posting.
 */
function readHtml(
  html: string,
  url: URL,
  rungs: { jsonLd: string; text: string }
): LinkRead | null {
  const found = jobPostingFromJsonLd(html, url)
  if (found && !found.closed && isComplete(found.posting))
    return stated(rungs.jsonLd, found.posting)
  const text = pageText(html, PAGE_LIMIT)
  return text.length >= MIN_DESCRIPTION
    ? { rung: rungs.text, posting: null, text }
    : null
}

const thin = (html: string) =>
  `it loaded, but showed ${pageText(html, PAGE_LIMIT).length} characters of text and no posting data`

/** The network side of the ladder, swapped for fakes in tests. */
export type LadderIo = {
  json: <T>(url: string) => Promise<T>
  fetchPage: (url: URL) => Promise<Page>
  render: RenderPage | null
}

const liveIo = (): LadderIo => ({
  json,
  fetchPage,
  render: pageRenderer(),
})

/**
 * Reads a posting link, cheapest rung first: the board's public API, then the page's JSON-LD or text, then a
 * rendered page when a renderer is set up. A link that redirects to a board, such as a Workable short link, gets
 * that board's API too. Throws UnreadableLink, naming each rung's failure, when none reads it.
 */
export async function readLink(
  url: string,
  io: LadderIo = liveIo()
): Promise<LinkRead> {
  if (!/^https?:\/\//i.test(url))
    throw new Error("Paste a link that starts with http:// or https://.")
  const attempts: Attempt[] = []
  let loading: Promise<Page> | undefined
  const page = () => (loading ??= io.fetchPage(new URL(url)))

  async function fromBoard(link: string) {
    const found = boardFor(link)
    if (!found) return null
    const rung = `${found.board.name} API`
    try {
      const posting = await found.board.read(found.match, {
        json: io.json,
        page: async () => {
          const loaded = await page()
          return "html" in loaded ? loaded.html : null
        },
      })
      if (posting.description.length >= MIN_DESCRIPTION)
        return stated(rung, posting)
      attempts.push({
        rung,
        reason: `it returned only ${posting.description.length} characters of description`,
      })
    } catch (error) {
      if (error instanceof PrivateAddressError) throw error
      attempts.push({ rung, reason: reason(error) })
    }
    return null
  }

  const board = await fromBoard(url)
  if (board) return board

  const loaded = await page()
  if ("reason" in loaded) {
    attempts.push({ rung: "Page", reason: loaded.reason })
    throw new UnreadableLink(attempts)
  }
  if (loaded.url.href !== new URL(url).href && !boardFor(url)) {
    const redirected = await fromBoard(loaded.url.href)
    if (redirected) return redirected
  }
  const fromPage = readHtml(loaded.html, loaded.url, {
    jsonLd: "JSON-LD",
    text: "Page text",
  })
  if (fromPage) return fromPage
  attempts.push({ rung: "Page", reason: thin(loaded.html) })

  // Only a page that loaded is rendered: a site that refused the fetch refuses a browser too.
  if (!io.render)
    attempts.push({
      rung: "Rendered page",
      reason: "rendering is off, set LIGHTPANDA_WS to turn it on",
    })
  else {
    try {
      const html = await io.render(loaded.url)
      const rendered = readHtml(html, loaded.url, {
        jsonLd: "Rendered JSON-LD",
        text: "Rendered page text",
      })
      if (rendered) return rendered
      attempts.push({ rung: "Rendered page", reason: thin(html) })
    } catch (error) {
      attempts.push({
        rung: "Rendered page",
        reason: error instanceof RenderError ? error.message : reason(error),
      })
    }
  }
  throw new UnreadableLink(attempts)
}
