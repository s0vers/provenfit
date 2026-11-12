import assert from "node:assert/strict"
import { test } from "node:test"

import { isGated } from "@/lib/jobs/web-search"

test("aggregators that make you sign up or pay are gated", () => {
  assert.equal(isGated("https://dailyremote.com/remote-job/frontend-123"), true)
  assert.equal(isGated("https://www.flexjobs.com/publicjobs/x"), true, "www is the same site")
  assert.equal(isGated("https://uk.talent.com/view?id=1"), true, "country subdomains too")
})

test("employer postings and free boards are not gated", () => {
  assert.equal(isGated("https://boards.greenhouse.io/acme/jobs/1"), false)
  assert.equal(isGated("https://jobs.lever.co/acme/abc"), false)
  assert.equal(isGated("https://acme.com/careers/frontend"), false)
  assert.equal(isGated("https://notdailyremote.com/job"), false, "a lookalike host is a different site")
  assert.equal(isGated("not a url"), false)
})
