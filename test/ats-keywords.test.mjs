import assert from "node:assert/strict"
import { test } from "node:test"

import {
  DENIAL,
  haystack,
  isScreenable,
  mentions,
  quotedFrom,
  tightened,
} from "@/lib/ats-keywords"

const keyword = (term, aliases = []) => ({ term, aliases, importance: "must", quote: "" })
const hit = (text, term) => mentions(haystack(text), keyword(term))

test("short terms match only as written", () => {
  assert.equal(hit("Built with C++ and C#", "C"), false, "C does not match C++ or C#")
  assert.equal(hit("Reported to the C-level team", "C"), false, "C does not match C-level")
  assert.equal(hit("Wrote services in C and Rust", "C"), true, "a bare C still matches")
  assert.equal(hit("Led R&D for two years", "R"), false, "R does not match R&D")
  assert.equal(hit("Owned the go-to-market launch", "Go"), false, "Go does not match go-to-market")
  assert.equal(hit("Backend services in Go and Rust", "Go"), true, "Go matches as written")
  assert.equal(hit("worked with a i team", "AI"), false, "AI does not match a i")
  assert.equal(hit("Built AI agents", "AI"), true, "AI matches")
})

test("longer terms match loosely but never shrink into another word", () => {
  assert.equal(hit("Styled with SAS reports", "Sass"), false, "Sass does not shrink into SAS")
  assert.equal(hit("Styled with Sass", "Sass"), true, "Sass matches Sass")
  assert.equal(hit("AI agent-driven development", "AI agents"), true, "plural matches singular")
  assert.equal(hit("Senior Full-Stack Developer", "Full-stack development"), true, "development matches developer")
  assert.equal(hit("Next.js, Node.js, CI/CD", "Next.js"), true, "dotted terms match")
  assert.equal(hit("Experience with JavaScript", "Java"), false, "Java does not match inside JavaScript")
})

test("a broader alias is dropped, a real one kept", () => {
  const aliasesOf = (term, aliases) => tightened(keyword(term, aliases)).aliases
  assert.deepEqual(aliasesOf("Long-running workflows", ["Workflows", "Workflow"]), [])
  assert.deepEqual(aliasesOf("PostgreSQL", ["Postgres"]), ["Postgres"])
  assert.deepEqual(aliasesOf("JavaScript", ["JS"]), ["JS"])
})

test("a denial is not support", () => {
  assert.equal(DENIAL.test("Jordan Rivera has never used Python, FastAPI, or Flask professionally."), true)
  assert.equal(DENIAL.test("Gap: Python/FastAPI/Flask"), true)
  assert.equal(DENIAL.test("Built real-time messaging with Socket.IO and Redis."), false)
})

test("work style and the posting title are never screened as keywords", () => {
  assert.equal(isScreenable({ ...keyword("Problem-solving"), kind: "soft" }), false)
  assert.equal(isScreenable({ ...keyword("Frontend Engineer"), kind: "title" }), false, "the title check owns the title")
  assert.equal(isScreenable({ ...keyword("Tailwind CSS"), kind: "tool" }), true)
})

test("a quote the posting never wrote is replaced by the posting sentence that names the term", () => {
  const posting = [
    "Frontend Engineer",
    "Strong skills in JavaScript/TypeScript, React, and modern frontend development.",
    "Experience with Next.js, CSS, and responsive UI design.",
  ].join("\n")
  const quoted = (term, quote) => quotedFrom(posting, { ...keyword(term), quote })?.quote
  assert.equal(quoted("React", "Strong skills in React"), "Strong skills in JavaScript/TypeScript, React, and modern frontend development.")
  assert.equal(quoted("CSS", "Experience with CSS and responsive UI design"), "Experience with Next.js, CSS, and responsive UI design.")
  assert.equal(quoted("Frontend Engineer", "Frontend Engineer at Velocity"), "Frontend Engineer")
  assert.equal(quoted("Next.js", "Experience with Next.js"), "Experience with Next.js", "a verbatim quote stays")
  assert.equal(quoted("Kubernetes", "Experience with Kubernetes"), undefined, "a term the posting never names is dropped")
})
