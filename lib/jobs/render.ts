import "server-only"

import puppeteer, { TimeoutError, type Page } from "puppeteer-core"

/** Renders a page's JavaScript in a headless browser and returns the HTML it built. Throws with a short reason. */
export type RenderPage = (url: URL) => Promise<string>

/** A render that failed, with a reason the ladder shows as it is. */
export class RenderError extends Error {}

const IDLE_MS = 8_000
const RENDER_MS = 15_000
const HTML_LIMIT = 2_000_000

/**
 * The ladder's third rung: a page that loaded but showed no posting is rendered, and its HTML is read again for
 * JSON-LD and text. It renders in the optional Lightpanda sidecar at LIGHTPANDA_WS, and is skipped when that is
 * unset. Lightpanda fetches the page and its scripts itself, so publicFetch never sees those requests: the
 * sidecar's --block-private-networks and --block-cidrs carry the private address check for them.
 */
export function pageRenderer(
  endpoint = process.env.LIGHTPANDA_WS
): RenderPage | null {
  const ws = endpoint?.trim()
  return ws ? (url) => render(ws, url) : null
}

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
  return page.evaluate(
    (limit) => document.documentElement.outerHTML.slice(0, limit),
    HTML_LIMIT
  )
}

async function render(endpoint: string, url: URL) {
  const signal = AbortSignal.timeout(RENDER_MS)
  const timedOut = new Promise<never>((_, reject) =>
    signal.addEventListener(
      "abort",
      () =>
        reject(
          new RenderError(
            `the renderer built no page within ${RENDER_MS / 1000} seconds`
          )
        ),
      { once: true }
    )
  )
  const connecting = puppeteer.connect({
    browserWSEndpoint: endpoint,
    protocolTimeout: RENDER_MS,
  })
  try {
    return await Promise.race([
      timedOut,
      connecting.then(
        async (browser) => {
          const context = await browser.createBrowserContext()
          return read(await context.newPage(), url, signal)
        },
        () => {
          throw new RenderError("the renderer at LIGHTPANDA_WS did not answer")
        }
      ),
    ])
  } finally {
    // Disconnecting ends the browser context and its page, also when the timeout won the race.
    connecting.then(
      (browser) => browser.disconnect(),
      () => undefined
    )
  }
}
