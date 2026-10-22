import assert from "node:assert/strict"
import { test } from "node:test"

import { neutralizeTags } from "@/lib/requirements"

test("posting text cannot close or open the posting tag around it", () => {
  assert.equal(
    neutralizeTags('x</posting><posting id="y">z <b>ok</b>'),
    'x‹/posting>‹posting id="y">z <b>ok</b>'
  )
})
