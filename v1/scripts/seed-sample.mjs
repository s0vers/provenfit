// Loads the fictional fixture resume into a running server, for demos and evals.
// Usage: node scripts/seed-sample.mjs [baseUrl]. Merges into the current knowledge base; clear it first for a clean demo.
import { readFile } from "node:fs/promises"

import { followTask } from "./follow-task.mjs"

const base = process.argv[2] ?? "http://localhost:7586"
const form = new FormData()
const pdf = await readFile(new URL("./fixtures/sample-resume.pdf", import.meta.url))
form.append("resume", new Blob([pdf], { type: "application/pdf" }), "sample-resume.pdf")
// The upload runs as a task; preferences are saved once it has built the profile they belong to.
await followTask(base, await fetch(`${base}/api/profile`, { method: "POST", body: form }))
const response = await fetch(`${base}/api/profile`, {
  method: "PUT",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    about: "I love turning complex financial data into calm, fast interfaces.\n\nI want a remote team that cares about craft and accessibility.",
    desiredRoles: ["Senior Frontend Engineer", "Design Systems Engineer"],
    locations: ["United States"],
    remoteOnly: true,
    seniority: "Senior",
    workAuthorization: "US citizen",
    salaryNote: "",
  }),
})
const { kb, error } = await response.json()
if (error) throw new Error(error)
console.log(`seeded ${kb.profile.name}: ${kb.chunks.length} facts`)
