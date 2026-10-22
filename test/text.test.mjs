import assert from "node:assert/strict"
import { test } from "node:test"

import { decodeEntities, escapeRegExp, htmlToText } from "@/lib/text"

test("entities decode in every spelling a board uses, and bad ones stay as written", () => {
  assert.equal(decodeEntities("It&#39;s &amp; it&#X27;s &#x27;"), "It's & it's '")
  assert.equal(decodeEntities("&nbsp;&quot;x&quot;"), ' "x"')
  assert.equal(decodeEntities("&#xZZ; &#1114112; &bogus;"), "&#xZZ; &#1114112; &bogus;")
})

test("board HTML becomes readable text", () => {
  assert.equal(
    htmlToText("<p>We use <b>Go</b>.</p><ul><li>Remote</li><li>It&#X27;s fine</li></ul>"),
    "We use Go .\n- Remote\n- It's fine"
  )
})

test("escaped text matches itself literally", () => {
  const term = "C++ (.NET) [x]"
  assert.equal(new RegExp(`^${escapeRegExp(term)}$`).test(term), true)
})
