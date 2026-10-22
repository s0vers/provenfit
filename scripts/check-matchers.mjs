// Checks the ATS keyword matcher and the third-person detector against the real source, with no server or
// database. Usage: npm run check:matchers
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { stripTypeScriptTypes } from "node:module"

const ats = readFileSync(new URL("../lib/ats.ts", import.meta.url), "utf8")
const claims = readFileSync(new URL("../lib/claims.ts", import.meta.url), "utf8")
const between = (src, from, to) => src.slice(src.indexOf(from), src.indexOf(to, src.indexOf(from)))
const strip = (ts) => stripTypeScriptTypes(ts)

const src = [
  between(ats, "const normalize =", "/** Text kept both"),
  between(ats, "const haystack =", "/** No resume holds"),
].join("\n")
const { haystack, mentions } = new Function(`${strip(src)}; return { haystack, mentions }`)()
const k = (term, aliases = []) => ({ term, aliases })
const hit = (text, term) => mentions(haystack(text), k(term))

assert.equal(hit("Built with C++ and C#", "C"), false, "C does not match C++ or C#")
assert.equal(hit("Reported to the C-level team", "C"), false, "C does not match C-level")
assert.equal(hit("Wrote services in C and Rust", "C"), true, "a bare C still matches")
assert.equal(hit("Led R&D for two years", "R"), false, "R does not match R&D")
assert.equal(hit("Owned the go-to-market launch", "Go"), false, "Go does not match go-to-market")
assert.equal(hit("Backend services in Go and Rust", "Go"), true, "Go matches as written")
assert.equal(hit("worked with a i team", "AI"), false, "AI does not match a i")
assert.equal(hit("Built AI agents", "AI"), true, "AI matches")
assert.equal(hit("Styled with SAS reports", "Sass"), false, "Sass does not shrink into SAS")
assert.equal(hit("Styled with Sass", "Sass"), true, "Sass matches Sass")
assert.equal(hit("AI agent-driven development", "AI agents"), true, "plural matches singular")
assert.equal(hit("Senior Full-Stack Developer", "Full-stack development"), true, "development matches developer")
assert.equal(hit("Next.js, Node.js, CI/CD", "Next.js"), true, "dotted terms match")
assert.equal(hit("Experience with JavaScript", "Java"), false, "Java does not match inside JavaScript")

const voice = between(claims, "const escape =", "export async function checkClaims").replace(/\/\*\*(?:(?!\*\/)[\s\S])*\*\/\s*$/, "")
const voiceSlips = new Function("claimPassages", `${strip(voice)}; return voiceSlips`)((docs) => [{ location: "S", text: docs.text }])
const third = (name, text) => voiceSlips({ text }, { profile: { name } })[0]?.claim ?? null
assert.equal(third("Will Hope Grant", "Hired people who will own a federal grant"), null, "common words that are name words do not flag")
assert.equal(third("Will Hope Grant", "Grant led the team"), "Grant", "a capitalized name word flags")
assert.equal(third("Jordan Rivera", "Integrated the HIS with billing"), null, "the acronym HIS is not his")
assert.equal(third("Jordan Rivera", "He built the queue"), "He", "a title-case pronoun flags")
assert.equal(third("José Núñez", "Built by José"), "José", "non-ASCII names match")
assert.equal(third("Jordan Rivera", "Led the hero section redesign"), null, "pronouns inside words do not flag")
const rules = [
  between(ats, "const DENIAL =", "\n", 0),
  between(ats, "const normalize =", "const isAlnum"),
  between(ats, "const words =", "type Facts"),
].join("\n")
const { DENIAL, tightened } = new Function(`${strip(rules)}; return { DENIAL, tightened }`)()
const aliasesOf = (term, aliases) => tightened({ term, aliases }).aliases
assert.deepEqual(aliasesOf("Long-running workflows", ["Workflows", "Workflow"]), [], "a broader alias is dropped")
assert.deepEqual(aliasesOf("PostgreSQL", ["Postgres"]), ["Postgres"], "a real alias is kept")
assert.deepEqual(aliasesOf("JavaScript", ["JS"]), ["JS"], "an abbreviation is kept")
assert.equal(DENIAL.test("Jordan Rivera has never used Python, FastAPI, or Flask professionally."), true, "a denial is not support")
assert.equal(DENIAL.test("Gap: Python/FastAPI/Flask"), true, "a gap title is not support")
assert.equal(DENIAL.test("Built real-time messaging with Socket.IO and Redis."), false, "a plain statement is support")
console.log("all matcher assertions passed")
