import assert from "node:assert/strict"
import { test } from "node:test"

import { claimPassages, droppedNumbers, resumeRole, voiceSlips } from "@/lib/passages"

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

const lead = {
  id: "exp-acme-lead",
  experienceIndex: 0,
  text: [
    "- Lead delivery of client web apps with Next.js 16 and React 19; coordinate a 3-member development team.",
    "- Made 2,300+ commits across 12 repositories from April 2024 to October 2026, including PR #2428.",
    "- Cut checkout latency by 40% after profiling the payment flow.",
    "- Set UI/UX standards, mentor developers, and helped publish two UI/UX themes on UI8.",
    "Front-end work: (1) an admin panel in four languages. (2) An agent inbox.",
  ].join("\n"),
}
const numbered = { profile: { name: "Jordan Rivera", experience: [{ title: "Lead", company: "Acme", bullets: [] }] }, chunks: [lead] }
const dropped = (...bullets) =>
  droppedNumbers(
    {
      coverLetter: { paragraphs: [{ text: "I coordinated a team and cut latency." }], closing: "" },
      resume: { summary: "", skills: [], experience: [{ roleId: lead.id, experienceIndex: 0, bullets: bullets.map((text) => ({ text, citation: lead.id })) }] },
    },
    numbered
  ).map((d) => `${d.location} ${d.claim}`)

test("a tailored bullet that drops a number its source states is flagged", () => {
  assert.deepEqual(dropped("Lead delivery of client web apps with Next.js and React and coordinate the development team"), ["B0.0 3-member"])
  assert.deepEqual(dropped("Cut checkout latency after profiling the payment flow"), ["B0.0 40%"])
  assert.deepEqual(dropped("Made commits across many repositories, including PR #2428"), ["B0.0 2,300+", "B0.0 12"])
  assert.deepEqual(dropped("Sets UI/UX standards and mentors developers on the team"), ["B0.0 two"], "a spelled-out count is a number too, and tense does not hide the source")
})

test("a number kept in any form, or kept by another bullet of the role, is not dropped", () => {
  assert.deepEqual(dropped("Coordinate a three-member development team delivering client web apps"), [], "a spelled-out number is kept")
  assert.deepEqual(dropped("Made 2,300 commits across 12 repositories"), [], "2,300+ survives as 2,300")
  assert.deepEqual(
    dropped("Lead delivery of client web apps with Next.js and React", "Coordinate a 3-member development team on client web apps"),
    [],
    "one source line split into two bullets keeps its number"
  )
})

test("versions, years, ids, list markers, and unrelated bullets are never dropped numbers", () => {
  assert.deepEqual(dropped("Lead delivery of client web apps; coordinate a 3-member development team"), [], "Next.js 16 and React 19 are versions")
  assert.deepEqual(dropped("Made 2,300+ commits across 12 repositories"), [], "the years and the PR number are not metrics")
  assert.deepEqual(dropped("Built the admin panel front end in four languages"), [], "(1) is a list marker")
  assert.deepEqual(dropped("Wrote the onboarding guide for new hires"), [], "a bullet that rewrites no source line has nothing to drop")
})
