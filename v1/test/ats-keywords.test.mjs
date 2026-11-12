import assert from "node:assert/strict"
import { test } from "node:test"

import {
  DENIAL,
  eitherOr,
  haystack,
  inWork,
  isScreenable,
  mentions,
  quotedFrom,
  resumeSections,
  sectionsWith,
  tightened,
  workPlace,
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

const pdf = [
  "Jordan Rivera",
  "Frontend engineer building React dashboards in Tailwind CSS",
  "jordan@example.com +1 555 0100",
  "SUMMARY",
  "Engineer with state management experience.",
  "SKILLS",
  "React · Tailwind CSS · GraphQL",
  "EXPERIENCE",
  "Engineer, Acme Remote · 2022 to Present",
  "• Built React dashboards with Redux Toolkit.",
  "PROJECTS",
  "Ledger Next.js, Prisma",
  "A budgeting app with GraphQL subscriptions.",
  "EDUCATION AND CERTIFICATIONS",
  "BSc Computer Science",
].join("\n")
const where = (term) => sectionsWith(resumeSections(pdf), keyword(term))

test("a keyword hit knows which resume section it is in", () => {
  assert.deepEqual(where("Tailwind CSS"), ["header", "skills"], "the headline is the header, not the summary")
  assert.deepEqual(where("React"), ["header", "skills", "experience"])
  assert.deepEqual(where("GraphQL"), ["skills", "projects"])
  assert.deepEqual(where("Computer Science"), ["education"], "a longer heading still starts its section")
  assert.deepEqual(where("Kubernetes"), [])
})

test("a must-have counts as shown in work only in experience or projects", () => {
  assert.equal(inWork(where("Tailwind CSS")), false)
  assert.equal(inWork(where("GraphQL")), true)
})

const kbFor = (chunks) => ({
  profile: { experience: [{ title: "Engineer", company: "Acme" }, { title: "Intern", company: "Globex" }], projects: [{ name: "Ledger" }] },
  chunks,
})

test("work evidence is placed under the role or project it happened in", () => {
  const kb = kbFor([
    { id: "exp-acme", kind: "experience", experienceIndex: 0, title: "Engineer at Acme", text: "Built dashboards" },
    { id: "fact-acme-ui", kind: "project", title: "Acme admin panel", text: "Admin panel for Acme in Tailwind CSS." },
    { id: "project-ledger", kind: "project", title: "Ledger", text: "A budgeting app." },
    { id: "note-hobby", kind: "note", title: "Hobby", text: "Plays chess." },
    { id: "summary", kind: "summary", title: "Summary", text: "Engineer at Acme who builds dashboards." },
  ])
  assert.deepEqual(workPlace(kb, "exp-acme"), { role: "Engineer at Acme" })
  assert.deepEqual(workPlace(kb, "fact-acme-ui"), { role: "Engineer at Acme" }, "a fact naming the employer belongs to that role")
  assert.deepEqual(workPlace(kb, "project-ledger"), { project: "Ledger" })
  assert.equal(workPlace(kb, "note-hobby"), undefined, "evidence with no role or project has nowhere honest to go")
  assert.equal(workPlace(kb, "summary"), undefined, "a summary naming the employer shows no work done there")
  assert.equal(workPlace(kb, "missing"), undefined)
})

const kw = (term, quote, importance = "must", aliases = []) => ({ term, aliases, importance, quote, kind: "tool" })
const stack =
  "Building web apps with React or Vue on the frontend and Node.js or TypeScript on the backend."

test("keywords the posting joins with or are one requirement, met by either", () => {
  const merged = eitherOr([kw("MySQL", "Working knowledge of MySQL or MongoDB"), kw("MongoDB", "Working knowledge of MySQL or MongoDB", "nice", ["Mongo"])])
  assert.deepEqual(merged.map((k) => [k.term, k.importance]), [["MySQL or MongoDB", "must"]], "a must on either side makes it a must")
  assert.equal(mentions(haystack("Built APIs on Express and MongoDB"), merged[0]), true, "MongoDB alone meets it")
  assert.equal(mentions(haystack("Built APIs on Express and Mongo"), merged[0]), true, "an alias of either meets it")
  assert.equal(mentions(haystack("Built APIs on Express"), merged[0]), false)
})

test("each or-list in a sentence is its own requirement, and an and-list is not one", () => {
  const terms = (ks) => eitherOr(ks).map((k) => k.term)
  assert.deepEqual(terms([kw("React", stack), kw("Vue", stack), kw("Node.js", stack), kw("TypeScript", stack)]), ["React or Vue", "Node.js or TypeScript"])
  const three = "Experience with React, Vue, or Angular."
  assert.deepEqual(terms([kw("React", three), kw("Vue", three), kw("Angular", three)]), ["React, Vue, or Angular"])
  assert.deepEqual(terms([kw("MySQL", "MySQL/PostgreSQL in production"), kw("PostgreSQL", "MySQL/PostgreSQL in production")]), ["MySQL or PostgreSQL"], "a slash between two keywords is an or")
  const both = "Experience with React and Vue."
  assert.deepEqual(terms([kw("React", both), kw("Vue", both)]), ["React", "Vue"])
})

test("a keyword the posting also asks for on its own stays a requirement of its own", () => {
  const terms = eitherOr([kw("MySQL", "Working knowledge of MySQL or MongoDB"), kw("MongoDB", "Strong MongoDB skills")]).map((k) => k.term)
  assert.deepEqual(terms, ["MySQL or MongoDB", "MongoDB"])
})
