import assert from "node:assert/strict"
import { test } from "node:test"

import { clip } from "@/lib/pdf/fit"

test("clip cuts a spaceless sentence at max instead of dropping its last character", () => {
  assert.equal(clip("abcdefghijklmnop", 5), "abcde…")
  assert.equal(clip("hello there world", 11), "hello…")
  assert.equal(clip("short", 10), "short")
})
