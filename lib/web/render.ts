import puppeteer, { TimeoutError, type BrowserContext, type Page } from "puppeteer-core"

import { PlainError } from "@/lib/ai/plain"

/**
 * Loads a page in a real browser engine and returns the HTML it built, with the address it ended on after any
 * redirect, meta refresh or script sent it on. Throws RenderError with a short reason.
 */
export type RenderPage = (url: URL) => Promise<{ url: URL; html: string }>

/** A render that failed, with a reason that can be shown as it is. */
export class RenderError extends PlainError {}

// How long a page may keep fetching before it is read as it stands.
const idleMs = 8_000
const renderMs = 20_000
const maxChars = 2_000_000

/** Loads the page until the network is idle or idleMs pass, whichever comes first, and takes the HTML it built. */
async function read(page: Page, url: URL, signal: AbortSignal) {
  try {
    const response = await page.goto(url.href, {
      waitUntil: "networkidle0",
      timeout: idleMs,
      signal,
    })
    if (response && !response.ok()) throw new RenderError(`The page answered ${response.status()}.`)
  } catch (error) {
    if (error instanceof RenderError) throw error
    // A page still fetching after idleMs has usually built what it shows already, so it is read as it stands.
    if (!(error instanceof TimeoutError))
      throw new RenderError("The browser could not load the page.", { cause: error })
  }
  const html = await page.evaluate(
    (limit) => document.documentElement.outerHTML.slice(0, limit),
    maxChars,
  )
  return { url: new URL(page.url()), html }
}

async function render(endpoint: string, url: URL) {
  const signal = AbortSignal.timeout(renderMs)
  const timedOut = new Promise<never>((_, reject) =>
    signal.addEventListener(
      "abort",
      () => reject(new RenderError(`The browser built no page within ${renderMs / 1000} seconds.`)),
      { once: true },
    ),
  )
  const connecting = puppeteer.connect({ browserWSEndpoint: endpoint, protocolTimeout: renderMs })
  let context: BrowserContext | undefined
  const work = connecting.then(
    async (browser) => {
      context = await browser.createBrowserContext()
      return read(await context.newPage(), url, signal)
    },
    () => {
      throw new RenderError("The page renderer did not answer.")
    },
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

/**
 * The renderer, or null where none runs. Many career sites build their posting in JavaScript, and many refuse a
 * client that is plainly not a browser, so a plain download reads nothing from them. Lightpanda is a headless
 * browser engine that runs as its own Compose service, and this drives it over the DevTools protocol.
 *
 * Its address is where Compose put the service, not something the user configures, so it comes from the
 * environment like the database address. Lightpanda fetches the page and its scripts itself, so publicFetch
 * never sees those requests: the service's own --block-private-networks and --block-cidrs flags are what keep
 * a page from reaching this machine or the local network.
 */
export function pageRenderer(endpoint = process.env.RENDERER_WS): RenderPage | null {
  const address = endpoint?.trim()
  return address ? (url) => render(address, url) : null
}
