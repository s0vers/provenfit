import { expect, test } from "vitest"

import { posting } from "@/lib/jobs/posting"
import { sources } from "@/lib/jobs/sources"

// The remote boards as they answer today. A board changes its API without notice, and only a live call shows it.
// The company boards are left out: they read listings from the database, which a refresh fills.
const boards = ["remotive", "himalayas", "jobicy", "remoteok", "arbeitnow"] as const
const titles = ["Frontend Engineer", "Software Engineer"]

test.each(boards)("%s answers a search with postings in the one shape", async (id) => {
  const found = await sources[id].search({ titles })
  console.log(
    `${id}: ${found.length} postings${found[0] ? `, first: ${found[0].title} at ${found[0].company}` : ""}`,
  )
  for (const one of found) posting.parse(one)
  expect(found.every((one) => one.title && one.url.startsWith("http"))).toBe(true)
  // A board with nothing for two common titles has most likely changed its API.
  expect(found.length).toBeGreaterThan(0)
})
