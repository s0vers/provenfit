import { createServer } from "node:http"
import type { AddressInfo } from "node:net"

import { expect, test } from "vitest"

import { htmlToText, pageText } from "@/lib/web/html"
import { fetchHtml, PageError } from "@/lib/web/page"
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
