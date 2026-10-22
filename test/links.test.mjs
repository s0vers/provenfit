import assert from "node:assert/strict"
import { test } from "node:test"

import { linkHref } from "@/lib/links"

test("a bare host gets https, mail and phone links are kept, scripts are refused", () => {
  assert.equal(linkHref("github.com/jane"), "https://github.com/jane")
  assert.equal(linkHref("  https://jane.dev  "), "https://jane.dev")
  assert.equal(linkHref("mailto:x@y"), "mailto:x@y")
  assert.equal(linkHref("tel:+15550100"), "tel:+15550100")
  assert.equal(linkHref("javascript:alert(1)"), null)
  assert.equal(linkHref("data:text/html,hi"), null)
  assert.equal(linkHref(""), null)
})
