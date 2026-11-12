import assert from "node:assert/strict"
import { createServer } from "node:http"
import { test } from "node:test"

import { PrivateAddressError, publicFetch } from "@/lib/jobs/public-fetch"

// A server on this machine stands in for anything a pasted link must not reach: the app itself, the database,
// a router admin page, or a cloud metadata endpoint. The check runs in undici's connect hook, so this test also
// catches an undici upgrade that stops calling it.
test("a link to this machine is refused before any request reaches it", async () => {
  let requests = 0
  const server = createServer((_, res) => {
    requests++
    res.end("private")
  })
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
  const { port } = server.address()
  try {
    for (const host of ["localhost", "127.0.0.1", "[::ffff:127.0.0.1]", "127.1"]) {
      await assert.rejects(
        publicFetch(new URL(`http://${host}:${port}/`)),
        PrivateAddressError,
        `${host} is refused`
      )
    }
    assert.equal(requests, 0, "the private server never saw a request")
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
  ]) {
    await assert.rejects(publicFetch(new URL(url)), PrivateAddressError, url)
  }
})
