import { createServer } from "node:http"
import type { AddressInfo } from "node:net"

import { expect, test } from "vitest"

import { htmlToText, pageText } from "@/lib/web/html"
import { fetchHtml, PageError } from "@/lib/web/page"
import { readPage } from "@/lib/web/read"
import { RenderError } from "@/lib/web/render"
import { PrivateAddressError, publicFetch } from "@/lib/web/public-fetch"

// A server on this machine stands in for anything a pasted link must not reach: the app itself, the database,
// a router's admin page, or a cloud metadata endpoint.
test("a link to this machine is refused before any request reaches it", async () => {
  let requests = 0
  const server = createServer((_, response) => {
    requests++
    response.end("private")
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const { port } = server.address() as AddressInfo
  try {
    for (const host of ["localhost", "127.0.0.1", "[::ffff:127.0.0.1]", "127.1"])
      await expect(publicFetch(new URL(`http://${host}:${port}/`)), host).rejects.toThrow(
        PrivateAddressError,
      )
    expect(requests).toBe(0)
  } finally {
    server.close()
  }
})

test("private literal addresses are refused without a lookup", async () => {
  for (const url of [
    "http://10.0.0.1/",
    "http://169.254.169.254/latest/meta-data/",
    "http://192.168.1.1/",
    "http://[::1]/",
    "http://[fd00::1]/",
  ])
    await expect(publicFetch(new URL(url)), url).rejects.toThrow(PrivateAddressError)
})

test("a page fetch refuses what is not a web link, and private links keep their own error", async () => {
  await expect(fetchHtml("not a link")).rejects.toThrow(PageError)
  await expect(fetchHtml("file:///etc/passwd")).rejects.toThrow("Only http and https")
  await expect(fetchHtml("http://127.0.0.1:7586/")).rejects.toThrow(PrivateAddressError)
})

test("posting HTML becomes plain text with line breaks and dashes for list items", () => {
  expect(
    htmlToText(
      "<p>You will run the platform.</p><ul><li>Five years</li><li>Go &amp; Rust</li></ul>",
    ),
  ).toBe("You will run the platform.\n- Five years\n- Go & Rust")
})

test("page text leaves out scripts, navigation and comments, and stops at the limit", () => {
  const html = `<nav>Home</nav><!-- hidden --><script>var x = "<p>no</p>"</script>
    <article><h1>Platform Engineer</h1><p>Run the&nbsp;platform.</p></article><footer>Legal</footer>`
  expect(pageText(html, 1000)).toBe("Platform Engineer\nRun the platform.")
  expect(pageText(html, 8)).toBe("Platform")
})

test("a page of unclosed tags is read in well under a second", () => {
  const started = performance.now()
  pageText("<".repeat(200_000), 1000)
  htmlToText("<script".repeat(50_000))
  expect(performance.now() - started).toBeLessThan(1000)
})

const shell = "<html><body><div id=root></div><script src=app.js></script></body></html>"
const posting = `<html><body><h1>Frontend Engineer</h1><p>${"Build our design system. ".repeat(20)}</p></body></html>`
const at = "https://jobs.example.com/frontend"
const refusedWith = (status: number) => async () => {
  const refused = new PageError(`The page answered ${status}.`)
  refused.status = status
  throw refused
}

test("a page with text to read is not loaded in the browser", async () => {
  let renders = 0
  const read = await readPage(at, {
    download: async () => ({ url: new URL(at), html: posting }),
    render: async () => (renders++, posting),
  })
  expect(read).toMatchObject({ rendered: false, html: posting })
  expect(renders).toBe(0)
})

test("a shell that builds itself with JavaScript, and a site that refuses the download, are read in the browser", async () => {
  const fromShell = await readPage(at, {
    download: async () => ({ url: new URL(`${at}?ref=1`), html: shell }),
    render: async (url) => {
      // The browser is sent where the download ended up, after its redirects.
      expect(url.href).toBe(`${at}?ref=1`)
      return posting
    },
  })
  expect(fromShell).toMatchObject({ rendered: true, html: posting })

  const refused = await readPage(at, { download: refusedWith(403), render: async () => posting })
  expect(refused).toMatchObject({ rendered: true, html: posting })
  expect(refused.url.href).toBe(at)
})

test("when the browser does no better, the download or its refusal is the answer", async () => {
  const broken = async () => {
    throw new RenderError("The page renderer did not answer.")
  }
  // A shell is still returned, so the caller can say the page had nothing to read.
  expect(
    await readPage(at, {
      download: async () => ({ url: new URL(at), html: shell }),
      render: broken,
    }),
  ).toMatchObject({ rendered: false, html: shell })
  await expect(readPage(at, { download: refusedWith(403), render: broken })).rejects.toThrow(
    "The page renderer did not answer.",
  )
  // With no renderer running, a refusal is reported as it was.
  await expect(readPage(at, { download: refusedWith(403), render: null })).rejects.toThrow(
    "The page answered 403.",
  )
})

test("a page that is gone, and a link to this machine, are never tried in the browser", async () => {
  let renders = 0
  const render = async () => (renders++, posting)
  await expect(readPage(at, { download: refusedWith(404), render })).rejects.toThrow("404")
  await expect(readPage("http://127.0.0.1:7587/", { render })).rejects.toThrow(PrivateAddressError)
  await expect(readPage("file:///etc/passwd", { render })).rejects.toThrow(PageError)
  expect(renders).toBe(0)
})
