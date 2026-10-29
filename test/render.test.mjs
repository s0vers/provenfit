import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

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
