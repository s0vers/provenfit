import assert from "node:assert/strict"
import { test } from "node:test"

import { profileChunks } from "@/lib/rag/chunk"

test("repeated stints and unsluggable names get distinct ids, the first unchanged", () => {
  const role = (title, company) => ({
    title,
    company,
    location: "",
    start: "2020",
    end: "2021",
    bullets: ["did things"],
  })
  const chunks = profileChunks(
    {
      name: "A",
      headline: "",
      summary: "",
      experience: [
        role("Engineer", "Acme"),
        role("Engineer", "Acme"),
        role("Engineer", "Acme"),
      ],
      projects: [
        { name: "日本語", description: "x", tech: [] },
        { name: "中文", description: "y", tech: [] },
      ],
      skills: [],
      education: [],
      certifications: [],
      links: [],
    },
    "resume"
  )
  assert.deepEqual(
    chunks.map((c) => c.id),
    [
      "exp-acme-engineer",
      "exp-acme-engineer-2",
      "exp-acme-engineer-3",
      "project-untitled",
      "project-untitled-2",
    ]
  )
})
