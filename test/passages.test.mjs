import assert from "node:assert/strict"
import { test } from "node:test"

import { voiceSlips } from "@/lib/passages"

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
