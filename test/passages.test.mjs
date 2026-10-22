import assert from "node:assert/strict"
import { test } from "node:test"

import { claimPassages, resumeRole, voiceSlips } from "@/lib/passages"

const docs = (summary) => ({
  coverLetter: { paragraphs: [{ text: "He would be glad to join." }], closing: "" },
  resume: { summary, experience: [], skills: [] },
})
const kb = (name) => ({ profile: { name, experience: [] }, chunks: [] })
const third = (name, text) => voiceSlips(docs(text), kb(name))[0]?.claim ?? null

test("third-person slips are flagged in the resume, never in the letter", () => {
  assert.equal(third("Will Hope Grant", "Hired people who will own a federal grant"), null, "common words that are name words do not flag")
  assert.equal(third("Will Hope Grant", "Grant led the team"), "Grant", "a capitalized name word flags")
  assert.equal(third("Jordan Rivera", "Integrated the HIS with billing"), null, "the acronym HIS is not his")
  assert.equal(third("Jordan Rivera", "He built the queue"), "He", "a title-case pronoun flags")
  assert.equal(third("José Núñez", "Built by José"), "José", "non-ASCII names match")
  assert.equal(third("Jordan Rivera", "Led the hero section redesign"), null, "pronouns inside words do not flag")
  assert.equal(voiceSlips(docs("Led the queue"), kb("Jordan Rivera")).length, 0, "the letter paragraph's He is not a resume slip")
})

// The application was written when Acme was role 0. A newer resume then added Globex, which sorts first.
const acme = { title: "Engineer", company: "Acme", bullets: ["Built the queue"] }
const globex = { title: "Lead", company: "Globex", bullets: ["Ran the team"] }
const resorted = {
  profile: { name: "Jordan Rivera", experience: [globex, acme] },
  chunks: [
    { id: "exp-globex-lead", experienceIndex: 0 },
    { id: "exp-acme-engineer", experienceIndex: 1 },
  ],
}
const bullet = (text) => ({ text, citation: "exp-acme-engineer" })

test("a stored role follows its chunk id after the profile is re-sorted", () => {
  assert.equal(resumeRole(resorted, { roleId: "exp-acme-engineer", experienceIndex: 0, bullets: [] }), acme)
  assert.equal(resumeRole(resorted, { experienceIndex: 0, bullets: [] }), globex, "a row from before roleId existed still uses its index")
  assert.equal(resumeRole(resorted, { roleId: "exp-initech-dev", experienceIndex: 0, bullets: [] }), undefined, "a retired role is gone, not someone else's role")
})

test("the claim check compares a tailored role with the role it was written for", () => {
  const tailored = {
    coverLetter: { paragraphs: [], closing: "" },
    resume: { summary: "", experience: [{ roleId: "exp-acme-engineer", experienceIndex: 0, bullets: [bullet("Built the queue"), bullet("Cut p95 latency 40%")] }], skills: [] },
  }
  assert.deepEqual(
    claimPassages(tailored, resorted).filter((p) => p.location.startsWith("B")).map((p) => p.text),
    ["Cut p95 latency 40%"],
    "the bullet Acme already had is not a claim; only the rewritten one is"
  )
})
