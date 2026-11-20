import { expect, test } from "vitest"

import { readProfiles } from "./cases"
import { labelProblems } from "./labels"

test("every profile's labels name its facts and the turns and requirements of its eval set", async () => {
  for (const profile of await readProfiles()) {
    const facts = new Set(profile.facts.map((fact) => fact.id))
    const postings = new Set(profile.postings.map((posting) => posting.id))
    const unknownPostings = profile.set.requirementLists
      .filter((list) => !postings.has(list.jobId))
      .map((list) => `no such posting ${list.jobId}`)
    expect({
      profile: profile.name,
      problems: [...labelProblems(profile.set, profile.labels, facts), ...unknownPostings],
    }).toEqual({ profile: profile.name, problems: [] })
  }
})
