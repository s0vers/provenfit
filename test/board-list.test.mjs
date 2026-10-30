import assert from "node:assert/strict"
import { test } from "node:test"

import { atsIds } from "@/lib/jobs/ats"
import {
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
