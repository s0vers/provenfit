import assert from "node:assert/strict"
import { test } from "node:test"

import nextConfig from "../next.config.ts"

test("every response refuses framing by other sites but allows its own", async () => {
  const rules = await nextConfig.headers()
  const all = rules.find((r) => r.source === "/:path*")
  assert.ok(all, "one rule covers every path")
  const header = (key) => all.headers.find((h) => h.key === key)?.value
  assert.equal(header("Content-Security-Policy"), "frame-ancestors 'self'")
  assert.equal(header("X-Frame-Options"), "SAMEORIGIN")
})
