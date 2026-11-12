// Builds the fictional knowledge base the search eval falls back to when .audit/search-eval/gold.json is missing:
// reads the fixture resume into a scratch database, saves the same preferences as seed-sample.mjs, makes the search
// plan, and writes the facts, profile, and plan to scripts/fixtures/search-eval/knowledge.json without vectors.
// The boards and gold postings beside it are written by hand. Rerun this only when the fixture resume changes.
// Usage: node --env-file=.env --import ./scripts/ts-register.mjs scripts/search-eval/build-fixture.mjs
import { execFileSync } from "node:child_process"
import { readFile, writeFile } from "node:fs/promises"

const CONTAINER = "provenfit-db-1"
const SCRATCH_DB = "provenfit_fixture"
const OUT = "scripts/fixtures/search-eval/knowledge.json"
process.env.DATABASE_URL = `postgres://provenfit:provenfit@localhost:7587/${SCRATCH_DB}`

const psql = (args) => execFileSync("docker", ["exec", CONTAINER, ...args], { stdio: "pipe" })
psql(["dropdb", "-U", "provenfit", "--if-exists", "--force", SCRATCH_DB])
psql(["createdb", "-U", "provenfit", SCRATCH_DB])

const { query } = await import("../../lib/db.ts")
const { ingestResume, savePreferences, currentKnowledgeBase } = await import("../../lib/knowledge.ts")
const { planFor } = await import("../../lib/jobs/search-plan.ts")

const pdf = await readFile("scripts/fixtures/sample-resume.pdf")
await ingestResume({ bytes: new Uint8Array(pdf), mimeType: "application/pdf" }, "sample-resume.pdf")
const before = await currentKnowledgeBase()
await savePreferences({
  ...before.preferences,
  about: "I love turning complex financial data into calm, fast interfaces.\n\nI want a remote team that cares about craft and accessibility.",
  desiredRoles: ["Senior Frontend Engineer", "Design Systems Engineer"],
  locations: ["United States"],
  remoteOnly: true,
  seniority: "Senior",
  workAuthorization: "US citizen",
  salaryNote: "",
})
const kb = await currentKnowledgeBase()
const plan = await planFor(kb, "fixture-build")

const [profile] = await query("select profile, preferences, resume_file_name from profile where id = 1")
const chunks = await query(
  `select id, kind, title, header, context, text, experience_index, status, source, note, content_hash
   from chunks order by kind, experience_index nulls last, id`
)
await writeFile(OUT, `${JSON.stringify({ profile, chunks, plan }, null, 2)}\n`)
console.log(`${OUT}: ${kb.profile.name}, ${chunks.length} facts, plan ${plan.titles.map((t) => t.title).join(" | ")}`)
psql(["dropdb", "-U", "provenfit", "--if-exists", "--force", SCRATCH_DB])
process.exit(0)
