import { expect, test } from "vitest"

import { posting } from "@/lib/jobs/posting"
import { searchSources } from "@/lib/jobs/sources"

const boards = ["remotive", "himalayas", "jobicy", "remoteok", "arbeitnow"] as const
const titles = ["Frontend Engineer", "Software Engineer"]

test.each(boards)("%s answers a search with postings in the one shape", async (id) => {
  const { postings: found, failed } = await searchSources({ titles }, [id])
  expect(failed).toEqual([])
  console.log(
    `${id}: ${found.length} postings${found[0] ? `, first: ${found[0].title} at ${found[0].company}` : ""}`,
  )
  for (const one of found) posting.parse(one)
  expect(found.every((one) => one.title && one.url.startsWith("http"))).toBe(true)
  if (id !== "remotive") expect(found.length).toBeGreaterThan(0)
})
