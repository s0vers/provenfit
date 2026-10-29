import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

import { TimeoutError } from "puppeteer-core"

import { readLink } from "@/lib/jobs/link-ladder"
import { PrivateAddressError } from "@/lib/jobs/public-fetch"
import { pageRenderer, RenderError } from "@/lib/jobs/render"

const fixture = (name) =>
  readFileSync(new URL(`./fixtures/links/${name}`, import.meta.url), "utf8")

const CAREERS = "https://careers.example.com/jobs/1234"
const THIN = "<html><body><div id='app'></div></body></html>"

/** The ladder's network, faked: no board answers, one page result, and the URLs the renderer was asked for. */
function fakeIo(page, render = async () => fixture("channable-page.html")) {
  const io = {
    rendered: [],
    json: async (url) => {
      throw new Error(`HTTP 404 for ${url}`)
    },
    fetchPage: async (url) => {
      if (page instanceof Error) throw page
      return typeof page === "string" ? { url, html: page } : page
    },
    render: render
      ? async (url) => {
          io.rendered.push(url.href)
          return render(url)
        }
      : null,
  }
  return io
}

test("rendering is off when LIGHTPANDA_WS is unset or blank", () => {
  assert.equal(pageRenderer(undefined), null)
  assert.equal(pageRenderer(""), null)
  assert.equal(pageRenderer("  "), null)
  assert.equal(typeof pageRenderer("ws://127.0.0.1:9222"), "function")
})

test("a page that loaded with thin text is rendered, and the rendered JSON-LD is read", async () => {
  const io = fakeIo(THIN)
  const read = await readLink(CAREERS, io)
  assert.deepEqual(io.rendered, [CAREERS])
  assert.equal(read.rung, "Rendered JSON-LD")
  assert.equal(read.posting.company, "Channable")
})

test("a page with a posting already in it is not rendered", async () => {
  const io = fakeIo(fixture("channable-page.html"))
  const read = await readLink(CAREERS, io)
  assert.equal(read.rung, "JSON-LD")
  assert.deepEqual(io.rendered, [])
})

for (const reason of [
  "HTTP 403, the site turns scripts away",
  "HTTP 999, the site turns scripts away",
  "HTTP 405, the site asks scripts to solve a captcha",
]) {
  test(`a bot wall is not rendered: ${reason}`, async () => {
    const io = fakeIo({ reason })
    await assert.rejects(readLink(CAREERS, io), (error) => {
      assert.match(error.message, new RegExp(`Page: ${reason}\\.`))
      assert.doesNotMatch(error.message, /Rendered page/)
      return true
    })
    assert.deepEqual(io.rendered, [])
  })
}

test("a link to a private address is refused before anything renders", async () => {
  const io = fakeIo(new PrivateAddressError())
  await assert.rejects(readLink("http://10.0.0.5/jobs/1", io), PrivateAddressError)
  assert.deepEqual(io.rendered, [])
})

test("with rendering off, the failure message says so", async () => {
  await assert.rejects(readLink(CAREERS, fakeIo(THIN, null)), (error) => {
    assert.match(
      error.message,
      /Rendered page: rendering is off, set LIGHTPANDA_WS to turn it on\./
    )
    return true
  })
})

test("a render that fails or stays thin is named in the failure message", async () => {
  const failed = fakeIo(THIN, async () => {
    throw new RenderError("the renderer at LIGHTPANDA_WS did not answer")
  })
  await assert.rejects(
    readLink(CAREERS, failed),
    /Rendered page: the renderer at LIGHTPANDA_WS did not answer\./
  )
  const thin = fakeIo(THIN, async () => THIN)
  await assert.rejects(
    readLink(CAREERS, thin),
    /Rendered page: it loaded, but showed 0 characters of text and no posting data\./
  )
})

/** A fake CDP connection: one page that loads with goto and holds html, and a log of goto, close and disconnect. */
function fakeBrowser({ goto = async () => ({ ok: () => true, status: () => 200 }), html = THIN } = {}) {
  const log = []
  const page = {
    goto: async (url, options) => {
      log.push("goto")
      return goto(url, options)
    },
    evaluate: async (_, limit) => html.slice(0, limit),
  }
  const context = { newPage: async () => page, close: async () => log.push("close") }
  const browser = {
    createBrowserContext: async () => context,
    disconnect: async () => log.push("disconnect"),
  }
  return { log, connect: async () => browser }
}

const renderWith = (fake, timeoutMs) =>
  pageRenderer("ws://lightpanda:9222", { connect: fake.connect, timeoutMs })(new URL(CAREERS))

/** Cleanup runs after the render settles, so the log is read a moment later. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 20))

test("a render returns the page's HTML, then closes its context and disconnects", async () => {
  const fake = fakeBrowser()
  assert.equal(await renderWith(fake), THIN)
  await settled()
  assert.deepEqual(fake.log, ["goto", "close", "disconnect"])
})

test("a non-2xx answer in the renderer is a RenderError, and the session still closes", async () => {
  const fake = fakeBrowser({ goto: async () => ({ ok: () => false, status: () => 404 }) })
  await assert.rejects(renderWith(fake), (error) => {
    assert.ok(error instanceof RenderError)
    assert.equal(error.message, "HTTP 404 in the renderer")
    return true
  })
  await settled()
  assert.deepEqual(fake.log, ["goto", "close", "disconnect"])
})

test("a page still loading after the idle wait is read as it stands", async () => {
  const fake = fakeBrowser({
    goto: async () => {
      throw new TimeoutError("Navigation timeout of 8000 ms exceeded")
    },
  })
  assert.equal(await renderWith(fake), THIN)
})

test("a page that fails to load names the renderer's reason", async () => {
  const fake = fakeBrowser({
    goto: async () => {
      throw new Error("CouldntConnect at http://172.28.0.2:5432/")
    },
  })
  await assert.rejects(renderWith(fake), (error) => {
    assert.ok(error instanceof RenderError)
    assert.equal(
      error.message,
      "the renderer could not load it (CouldntConnect at http://172.28.0.2:5432/)"
    )
    return true
  })
  await settled()
  assert.deepEqual(fake.log, ["goto", "close", "disconnect"])
})

test("a render past the overall timeout fails with the time, and the session still closes", async () => {
  const fake = fakeBrowser({
    goto: (_, { signal }) =>
      new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason))),
  })
  await assert.rejects(renderWith(fake, 50), /the renderer built no page within 0\.05 seconds/)
  await settled()
  assert.deepEqual(fake.log, ["goto", "close", "disconnect"])
})

test("rendered HTML is held to 2 MB of UTF-8, without half a character at the cut", async () => {
  const ascii = await renderWith(fakeBrowser({ html: "a".repeat(3_000_000) }))
  assert.equal(ascii.length, 2_000_000)
  // The euro sign is 3 bytes, so 2,000,000 bytes end two bytes into one.
  const euros = await renderWith(fakeBrowser({ html: "€".repeat(1_000_000) }))
  assert.equal(Buffer.byteLength(euros), 1_999_998)
  assert.match(euros, /^€+$/)
})

test("a renderer that does not answer is named, with nothing to close", async () => {
  const connect = async () => {
    throw new Error("connect ECONNREFUSED 127.0.0.1:9222")
  }
  await assert.rejects(pageRenderer("ws://127.0.0.1:9222", { connect })(new URL(CAREERS)), (error) => {
    assert.ok(error instanceof RenderError)
    assert.equal(error.message, "the renderer at LIGHTPANDA_WS did not answer")
    return true
  })
})
