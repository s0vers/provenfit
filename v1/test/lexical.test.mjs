import assert from "node:assert/strict"
import { test } from "node:test"

import { bm25, terms, tokenize } from "@/lib/rag/lexical"

test("spellings of one role word become one term", () => {
  for (const title of ["Fullstack Engineer", "Full-Stack Engineer", "full stack engineer", "Full Stack Developer", "Full-stack Dev"])
    assert.deepEqual(terms(title), ["fullstack", "engineer"])
  assert.deepEqual(terms("Front-end Eng"), ["frontend", "engineer"])
  assert.deepEqual(terms("Back End Developer"), ["backend", "engineer"])
  assert.deepEqual(terms("Sr. Frontend Engineer"), ["senior", "frontend", "engineer"])
})

test("words that only contain a role word keep their spelling", () => {
  assert.deepEqual(terms("DevOps engineering backstage"), ["devops", "engineering", "backstage"])
})

test("BM25 matches a joined spelling to a split one, in either direction", () => {
  const score = bm25(["Fullstack Engineer at Acme", "Data Analyst at Acme", "Payroll Specialist"])
  assert.ok(score("Full-Stack Developer")[0] > 0)
  assert.equal(score("Full-Stack Developer")[1], 0)
  assert.ok(bm25(["Full stack dev, React"])("Fullstack Engineer")[0] > 0)
})

test("tokenize keeps the plain tokens Postgres full-text search reads", () => {
  assert.deepEqual(tokenize("Full-stack dev"), ["full", "stack", "dev"])
})
