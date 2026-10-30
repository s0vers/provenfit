import assert from "node:assert/strict"
import { test } from "node:test"

import { atsIds } from "@/lib/jobs/ats"
import {
  boardSlug,
  formatBoardList,
  parseBoardList,
  readBoardList,
} from "@/lib/jobs/board-list"

test("A board list reads quoted names with commas and doubled quotes", () => {
  const boards = parseBoardList(
    'slug,name\nacme,"Acme, Inc."\nquote,"The ""Best"" Co"\nplain,Plain Co\n'
  )
  assert.deepEqual(boards, [
    { slug: "acme", name: "Acme, Inc." },
    { slug: "quote", name: 'The "Best" Co' },
    { slug: "plain", name: "Plain Co" },
  ])
})

test("A board list reads Windows line endings and skips blank lines", () => {
  assert.deepEqual(parseBoardList("slug,name\r\nacme,Acme\r\n\r\nzeta,\r\n"), [
    { slug: "acme", name: "Acme" },
    // A board with no name goes by its slug.
    { slug: "zeta", name: "zeta" },
  ])
})

test("A board list is written sorted, one board per slug whatever its case, and reads back the same", () => {
  const text = formatBoardList([
    { slug: "zeta", name: "Zeta" },
    { slug: "Acme", name: "Acme, Inc." },
    { slug: "acme", name: "A duplicate" },
  ])
  assert.equal(text, 'slug,name\nAcme,"Acme, Inc."\nzeta,Zeta\n')
  assert.deepEqual(parseBoardList(text), [
    { slug: "Acme", name: "Acme, Inc." },
    { slug: "zeta", name: "Zeta" },
  ])
})

test("Every committed board list loads, with unique slugs, as its file holds it", async () => {
  for (const ats of atsIds) {
    const boards = await readBoardList(ats)
    assert.ok(boards.length > 1000, `${ats} lists ${boards.length} boards`)
    assert.equal(
      new Set(boards.map((b) => b.slug.toLowerCase())).size,
      boards.length
    )
    assert.deepEqual(parseBoardList(formatBoardList(boards)), boards)
  }
})

// Links as the Common Crawl index returned them on 2026-10-30.
test("A crawled link names its board", () => {
  const cases = [
    [
      "ashby",
      "https://jobs.ashbyhq.com/0g/0b157aaa-27a4-4ffd-b978-ac8c8565f0fe?utm_source=Longhash+job+board&utm_medium=getro.com&gh_src=Longhash+job+board",
      "0g",
    ],
    ["ashby", "https://jobs.ashbyhq.com/Anthos%20Capital", "Anthos Capital"],
    [
      "ashby",
      "https://jobs.ashbyhq.com/ellipsislabs/0664c1db-ef07-44fc-947e-fda5a2948ee9/application?embed=true",
      "ellipsislabs",
    ],
    [
      "lever",
      "https://jobs.lever.co/100ms/4c9f19c7-4432-4394-ba93-167319c68adc?utm_source=Accel+job+board",
      "100ms",
    ],
    [
      "greenhouse",
      "https://job-boards.greenhouse.io/canonical/jobs/5150422",
      "canonical",
    ],
    [
      "greenhouse",
      "https://boards.greenhouse.io/embed/job_board?for=airbnb&b=https%3A%2F%2Fcareers.airbnb.com",
      "airbnb",
    ],
    [
      "greenhouse",
      "https://boards.greenhouse.io/embed/job_app?token=123&for=figma",
      "figma",
    ],
  ]
  for (const [ats, url, slug] of cases)
    assert.equal(boardSlug(ats, url), slug, url)
})

test("A crawled link with no board in it names none", () => {
  assert.equal(
    boardSlug("greenhouse", "https://boards.greenhouse.io/embed/job_board/js"),
    null
  )
  assert.equal(boardSlug("ashby", "https://jobs.ashbyhq.com/"), null)
  assert.equal(boardSlug("lever", "https://jobs.lever.co/%E0%A4%A"), null)
  assert.equal(boardSlug("lever", "https://jobs.lever.co/<script>"), null)
})
