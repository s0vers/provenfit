import puppeteer, { TimeoutError, type BrowserContext, type Page } from "puppeteer-core"

import { PlainError } from "@/lib/ai/plain"

export type RenderPage = (url: URL) => Promise<{ url: URL; html: string }>

export class RenderError extends PlainError {}

const idleMs = 8_000
const renderMs = 20_000
const maxChars = 2_000_000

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
    void work
      .catch(() => undefined)
      .then(async () => {
        await context?.close().catch(() => undefined)
        const browser = await connecting.catch(() => undefined)
        await browser?.disconnect().catch(() => undefined)
      })
  }
}

export function pageRenderer(endpoint = process.env.RENDERER_WS): RenderPage | null {
  const address = endpoint?.trim()
  return address ? (url) => render(address, url) : null
}
