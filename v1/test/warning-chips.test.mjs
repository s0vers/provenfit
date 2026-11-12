import assert from "node:assert/strict"
import { test } from "node:test"

import { warningChipItems, warningList } from "@/components/warning-chips"

const labels = (items) => items.map((item) => item.label)

test("a chip shows the item's label, else the known code's, else the code", () => {
  const items = warningChipItems([
    { code: "review-failed", label: "Review failed", message: "timed out" },
    { code: "ats-missing", message: "no keywords" },
    { code: "source:remoteok", message: "answered 503 three times" },
  ])
  assert.deepEqual(labels(items), [
    "Review failed",
    "No ATS score",
    "source:remoteok",
  ])
})

test("a repeated code shows once, with its last message", () => {
  const items = warningChipItems([
    { code: "score-missing", message: "first" },
    { code: "claims-unchecked", message: "other" },
    { code: "score-missing", message: "second" },
  ])
  assert.deepEqual(
    items.map((item) => [item.code, item.message]),
    [
      ["score-missing", "second"],
      ["claims-unchecked", "other"],
    ]
  )
})

test("an item's own Retry wins over the list's Retry for its code", () => {
  const own = () => {}
  const listed = () => {}
  const items = warningChipItems(
    [
      { code: "ats-missing", message: "", onRetry: own },
      { code: "claims-unchecked", message: "" },
      { code: "score-missing", message: "" },
    ],
    { "ats-missing": listed, "claims-unchecked": listed }
  )
  assert.deepEqual(
    items.map((item) => item.onRetry),
    [own, listed, undefined]
  )
})

test("a stored warnings record keeps its codes and messages", () => {
  assert.deepEqual(warningList({ "ats-missing": "no keywords" }), [
    { code: "ats-missing", message: "no keywords" },
  ])
  assert.deepEqual(warningList(), [])
})

test("a code named like an object property still shows as itself", () => {
  assert.deepEqual(
    labels(warningChipItems([{ code: "constructor", message: "" }])),
    ["constructor"]
  )
})
