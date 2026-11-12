import assert from "node:assert/strict"
import { test } from "node:test"

import { defaultLocation, pageRun } from "@/lib/search-page"

test("with no run, the page opens on a new search", () => {
  assert.deepEqual(pageRun({ live: false }), { show: "new" })
})

test("with only a daily run, the page opens on it", () => {
  assert.deepEqual(pageRun({ live: false, latestRunId: "daily" }), {
    show: "run",
    runId: "daily",
  })
})

test("a running search shows over the newest run", () => {
  assert.deepEqual(
    pageRun({ live: true, liveRunId: "now", latestRunId: "daily" }),
    { show: "live" }
  )
  // Before the search saves its run, it has none to compare.
  assert.deepEqual(pageRun({ live: true, latestRunId: "daily" }), {
    show: "live",
  })
})

test("a run asked for by id shows, even while another search runs", () => {
  assert.deepEqual(
    pageRun({ asked: "old", live: true, liveRunId: "now", latestRunId: "now" }),
    { show: "run", runId: "old" }
  )
  assert.deepEqual(pageRun({ asked: "now", live: true, liveRunId: "now" }), {
    show: "live",
  })
})

test("a failed or empty run shows like any other", () => {
  // The page reads the run's status itself; picking only needs that it is the newest.
  assert.deepEqual(pageRun({ live: false, latestRunId: "failed" }), {
    show: "run",
    runId: "failed",
  })
})

test("a search started from the Overview starts fresh instead of showing the newest run", () => {
  assert.deepEqual(pageRun({ q: "", live: false, latestRunId: "daily" }), {
    show: "new",
  })
  assert.deepEqual(pageRun({ q: "Rust", live: true, latestRunId: "daily" }), {
    show: "live",
  })
})

test("a new search looks in the first place the preferences name", () => {
  assert.equal(defaultLocation(["United States", "Canada"]), "United States")
  assert.equal(defaultLocation([]), "")
})

test("a remote note is not a place to search", () => {
  assert.equal(
    defaultLocation([
      "Remote (international, must hire in Brazil)",
      "São Paulo",
    ]),
    "São Paulo"
  )
  assert.equal(defaultLocation(["Remote", "Anywhere"]), "")
  // A note in brackets after a place keeps the place.
  assert.equal(defaultLocation(["Berlin (hybrid)"]), "Berlin")
})
