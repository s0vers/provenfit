import assert from "node:assert/strict"
import { afterEach, test } from "node:test"

import { jobSources } from "@/lib/jobs/sources"

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})

const job = (id, position) => ({
  id,
  position,
  company: "Acme",
  url: `https://remoteok.com/remote-jobs/${id}`,
  description: "",
  date: "2026-10-01T00:00:00Z",
})

/** Remote OK, faked: postings by tag, and the tags asked for. */
function fakeRemoteOk(byTag) {
  const asked = []
  globalThis.fetch = async (url) => {
    const tag = new URL(url).searchParams.get("tag")
    asked.push(tag)
    return Response.json([{ legal: "terms" }, ...(byTag[tag] ?? [])])
  }
  return asked
}

const search = (titles) =>
  jobSources.remoteok.fetch({ titles, criteria: {}, home: null })

test("Remote OK keeps only postings whose title matches the one searched", async () => {
  fakeRemoteOk({
    fullstack: [
      job(1, "Senior Full Stack Engineer"),
      job(2, "Accounting Manager"),
      job(3, "Full-Stack Developer"),
    ],
  })
  const jobs = await search(["Full-Stack Engineer"])
  assert.deepEqual(
    jobs.map((j) => j.id),
    ["remoteok:1", "remoteok:3"]
  )
})

test("Remote OK returns nothing when every tag returns only noise", async () => {
  const asked = fakeRemoteOk({
    frontend: [job(1, "Backend Engineer")],
    engineer: [job(2, "Accounting Manager")],
  })
  assert.deepEqual(await search(["Senior Frontend Engineer"]), [])
  assert.deepEqual(asked, ["frontend", "engineer"])
})

test("Remote OK tries the next word when a tag returns nothing that matches", async () => {
  const asked = fakeRemoteOk({
    react: [job(1, "React Developer"), job(2, "Product Designer")],
    native: [job(3, "React Native Engineer")],
  })
  const jobs = await search(["React Native Developer"])
  assert.deepEqual(asked, ["react", "native"])
  assert.deepEqual(
    jobs.map((j) => j.id),
    ["remoteok:3"]
  )
})
