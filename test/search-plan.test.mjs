import assert from "node:assert/strict"
import { test } from "node:test"

import { matchesTitle, searchTitles } from "@/lib/jobs/search-plan"

test("a title matches in any word order", () => {
  assert.equal(matchesTitle("Software Engineer, Frontend", ["Frontend Engineer"]), true)
  assert.equal(matchesTitle("Engineer (Frontend)", ["Frontend Engineer"]), true)
})

test("seniority words on either side do not matter", () => {
  assert.equal(matchesTitle("Senior Frontend Engineer", ["Frontend Engineer"]), true)
  assert.equal(matchesTitle("Frontend Engineer II", ["Sr. Frontend Engineer"]), true)
  assert.equal(matchesTitle("Staff Engineer, Frontend", ["Lead Frontend Engineer"]), true)
  assert.equal(matchesTitle("Entry-level Data Analyst", ["Data Analyst"]), true)
})

test("every remaining word of some title must appear", () => {
  assert.equal(matchesTitle("Backend Engineer", ["Frontend Engineer"]), false)
  assert.equal(matchesTitle("Frontend Designer", ["Frontend Engineer"]), false)
  assert.equal(matchesTitle("Backend Engineer", ["Frontend Engineer", "Backend Engineer"]), true)
})

test("spellings of one word match each other, and a developer is an engineer", () => {
  assert.equal(matchesTitle("Front-end Developer", ["Frontend Developer"]), true)
  assert.equal(matchesTitle("Fullstack-Developer (100% Remote)", ["Full-Stack Engineer"]), true)
  assert.equal(matchesTitle("Full Stack Web Developer", ["Full-Stack Engineer"]), true)
  assert.equal(matchesTitle("Back End Engineer", ["Backend Developer"]), true)
  assert.equal(matchesTitle("Frontend Developer", ["Full-Stack Engineer"]), false)
})

test("a title of only seniority words, or no titles, matches nothing", () => {
  assert.equal(matchesTitle("Senior Engineer", ["Senior"]), false)
  assert.equal(matchesTitle("Senior Engineer", []), false)
})

const plan = {
  titles: [
    { title: "Frontend Engineer", kind: "chosen" },
    { title: "UI Engineer", kind: "lateral" },
  ],
  basis: "x",
  createdAt: "2026-10-27T00:00:00.000Z",
}

test("an empty focus searches the plan's titles", () => {
  assert.deepEqual(searchTitles({ query: "" }, plan), ["Frontend Engineer", "UI Engineer"])
  assert.deepEqual(searchTitles({ query: "   " }, plan), ["Frontend Engineer", "UI Engineer"])
})

test("a typed focus replaces the plan", () => {
  assert.deepEqual(searchTitles({ query: " Design Engineer " }, plan), ["Design Engineer"])
})
