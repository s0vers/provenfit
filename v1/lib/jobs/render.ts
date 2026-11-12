import "server-only"

import puppeteer, {
  TimeoutError,
  type Browser,
  type BrowserContext,
  type Page,
} from "puppeteer-core"

/** Renders a page's JavaScript in a headless browser and returns the HTML it built. Throws with a short reason. */
export type RenderPage = (url: URL) => Promise<string>

/** Opens a CDP connection to the browser at endpoint, swapped for a fake in tests. */
export type Connect = (endpoint: string, timeoutMs: number) => Promise<Browser>

/** A render that failed, with a reason the ladder shows as it is. */
export class RenderError extends Error {}

const IDLE_MS = 8_000
const RENDER_MS = 15_000
const HTML_LIMIT = 2_000_000

const connectCdp: Connect = (endpoint, timeoutMs) =>
  puppeteer.connect({ browserWSEndpoint: endpoint, protocolTimeout: timeoutMs })

/**
 * The ladder's third rung: a page that loaded but showed no posting is rendered, and its HTML is read again for
 * JSON-LD and text. It renders in the optional Lightpanda sidecar at LIGHTPANDA_WS, and is skipped when that is
 * unset. Lightpanda fetches the page and its scripts itself, so publicFetch never sees those requests: the
 * sidecar's --block-private-networks and --block-cidrs carry the private address check for them.
 */
export function pageRenderer(
  endpoint = process.env.LIGHTPANDA_WS,
  { connect = connectCdp, timeoutMs = RENDER_MS } = {}
): RenderPage | null {
  const ws = endpoint?.trim()
  return ws ? (url) => render(ws, url, connect, timeoutMs) : null
}

/** At most HTML_LIMIT bytes of UTF-8, the same cap the plain page has. Streaming drops a character cut in two. */
const capped = (html: string) =>
  Buffer.byteLength(html) <= HTML_LIMIT
    ? html
    : new TextDecoder().decode(Buffer.from(html).subarray(0, HTML_LIMIT), {
        stream: true,
      })

/** Loads the page until the network is idle or IDLE_MS pass, whichever comes first, and takes the HTML it built. */
async function read(page: Page, url: URL, signal: AbortSignal) {
  try {
    const response = await page.goto(url.href, {
      waitUntil: "networkidle0",
      timeout: IDLE_MS,
      signal,
    })
    if (response && !response.ok())
      throw new RenderError(`HTTP ${response.status()} in the renderer`)
  } catch (error) {
    if (error instanceof RenderError) throw error
    // A page still fetching after IDLE_MS has usually built its posting already, so it is read as it stands.
    if (!(error instanceof TimeoutError))
      throw new RenderError(
        `the renderer could not load it (${(error as Error).message})`
      )
  }
  // Characters bound the transfer, since a character is at least one byte; capped then cuts to bytes.
  const html = await page.evaluate(
    (limit) => document.documentElement.outerHTML.slice(0, limit),
    HTML_LIMIT
  )
  return capped(html)
}

async function render(
  endpoint: string,
  url: URL,
  connect: Connect,
  timeoutMs: number
) {
  const signal = AbortSignal.timeout(timeoutMs)
  const timedOut = new Promise<never>((_, reject) =>
    signal.addEventListener(
      "abort",
      () =>
        reject(
          new RenderError(
            `the renderer built no page within ${timeoutMs / 1000} seconds`
          )
        ),
      { once: true }
    )
  )
  const connecting = connect(endpoint, timeoutMs)
  let context: BrowserContext | undefined
  const work = connecting.then(
    async (browser) => {
      context = await browser.createBrowserContext()
      return read(await context.newPage(), url, signal)
    },
    () => {
      throw new RenderError("the renderer at LIGHTPANDA_WS did not answer")
    }
  )
  try {
    return await Promise.race([timedOut, work])
  } finally {
    // Once the work settles, which the signal bounds, the context and its page close, then the connection does.
    void work
      .catch(() => undefined)
      .then(async () => {
        await context?.close().catch(() => undefined)
        const browser = await connecting.catch(() => undefined)
        await browser?.disconnect().catch(() => undefined)
      })
  }
}
