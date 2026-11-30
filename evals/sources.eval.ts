import { expect, test } from "vitest"

import { posting } from "@/lib/jobs/posting"
import { searchSources, sources } from "@/lib/jobs/sources"

const boards = ["remotive", "himalayas", "jobicy", "remoteok", "arbeitnow"] as const
const titles = ["Frontend Engineer", "Software Engineer"]

test.each(boards)("%s answers a search with postings in the one shape", async (id) => {
  const { postings: found, failed } = await searchSources({ titles }, [id])
  expect(failed).toEqual([])
  console.log(
    `${id}: ${found.length} postings${found[0] ? `, first: ${found[0].title} at ${found[0].company}` : ""}`,
  )
  for (const one of found) posting.parse(one)
  const source = sources[id]
  const listed = source.listing === "whole" ? await source.read() : found
  console.log(`${id}: ${listed.length} postings listed`)
  for (const one of listed) posting.parse(one)
  expect(listed.every((one) => one.title && one.url.startsWith("http"))).toBe(true)
  expect(listed.length).toBeGreaterThan(0)
  if (source.listing !== "whole") return
  const wanted = listed[0]
  const { postings: matched } = await searchSources({ titles: [wanted.title] }, [id])
  expect(matched.map((one) => one.externalId)).toContain(wanted.externalId)
})
