import assert from "node:assert/strict"
import { afterEach, test } from "node:test"

import { jobSources } from "@/lib/jobs/sources"

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})

/** A board faked by URL: `answer` gets each URL asked for and returns that page's JSON. */
function fakeBoard(answer) {
  const asked = []
  globalThis.fetch = async (url) => {
    asked.push(url)
    return Response.json(answer(new URL(url)))
  }
  return asked
}

const search = (source, titles) =>
  jobSources[source].fetch({
    titles,
    criteria: { onlyEligible: false },
    home: null,
  })

const himalayasJob = (n, title) => ({
  title,
  excerpt: "",
  companyName: "Acme",
  description: "",
  pubDate: 1793000000,
  applicationLink: `https://acme.example/jobs/${n}`,
  guid: `https://himalayas.app/companies/acme/jobs/${n}`,
})

/** Himalayas as recorded: 20 to a page, `page` from 1, offset and totalCount beside the jobs. */
const himalayas = (titles, matching) => (url) => {
  const page = Number(url.searchParams.get("page") ?? 1)
  const start = (page - 1) * 20
  return {
    offset: start,
    limit: 20,
    totalCount: titles.length,
    jobs: titles
      .slice(start, start + 20)
      .map((t, i) =>
        himalayasJob(start + i, matching(start + i) ? t : "Accountant")
      ),
  }
}

test("Himalayas reads every page while pages still hold the title", async () => {
  const asked = fakeBoard(
    himalayas(Array(45).fill("Product Engineer"), () => true)
  )
  const jobs = await search("himalayas", ["Product Engineer"])
  assert.equal(jobs.length, 45)
  assert.deepEqual(
    asked.map((u) => new URL(u).searchParams.get("page")),
    [null, "2", "3"]
  )
})

test("Himalayas stops at the first page with no matching title", async () => {
  const asked = fakeBoard(
    himalayas(Array(100).fill("Product Engineer"), (n) => n < 25)
  )
  await search("himalayas", ["Product Engineer"])
  // Page 2 holds postings 20 to 39, five of which match; page 3 holds none.
  assert.equal(asked.length, 3)
})

test("Himalayas reads at most five pages for one title", async () => {
  const asked = fakeBoard(
    himalayas(Array(500).fill("Product Engineer"), () => true)
  )
  const jobs = await search("himalayas", ["Product Engineer"])
  assert.equal(asked.length, 5)
  assert.equal(jobs.length, 100)
})

const jobicyJob = (id, jobTitle) => ({
  id,
  url: `https://jobicy.com/jobs/${id}`,
  jobTitle,
  companyName: "Acme",
  jobGeo: "Anywhere",
  jobExcerpt: "",
  jobDescription: "",
  pubDate: "2026-10-26 10:00:00",
})

test("Jobicy follows nextCursor until hasMore is false", async () => {
  const pages = {
    "": {
      jobs: [jobicyJob(1, "Product Engineer")],
      hasMore: true,
      nextCursor: "c2",
    },
    c2: {
      jobs: [jobicyJob(2, "Senior Product Engineer")],
      hasMore: true,
      nextCursor: "c3",
    },
    c3: {
      jobs: [jobicyJob(3, "Product Engineer II")],
      hasMore: false,
      nextCursor: null,
    },
  }
  const asked = fakeBoard((url) => pages[url.searchParams.get("cursor") ?? ""])
  const jobs = await search("jobicy", ["Product Engineer"])
  assert.deepEqual(
    jobs.map((j) => j.id),
    ["jobicy:1", "jobicy:2", "jobicy:3"]
  )
  assert.equal(asked.length, 3)
})

test("Jobicy stops at a page with no matching title", async () => {
  const pages = {
    "": { jobs: [jobicyJob(1, "Sales Lead")], hasMore: true, nextCursor: "c2" },
    c2: {
      jobs: [jobicyJob(2, "Product Engineer")],
      hasMore: false,
      nextCursor: null,
    },
  }
  const asked = fakeBoard((url) => pages[url.searchParams.get("cursor") ?? ""])
  await search("jobicy", ["Product Engineer"])
  assert.equal(asked.length, 1)
})

const arbeitnowJob = (slug, title) => ({
  slug,
  company_name: "Acme",
  title,
  description: "",
  remote: true,
  url: `https://www.arbeitnow.com/jobs/${slug}`,
  tags: [],
  job_types: [],
  location: "Berlin",
  created_at: 1793000000,
})

const ARBEITNOW = "https://www.arbeitnow.com/api/job-board-api"

test("Arbeitnow follows links.next for three pages, matches or not", async () => {
  const asked = fakeBoard((url) => {
    const page = Number(url.searchParams.get("page") ?? 1)
    return {
      data: [
        arbeitnowJob(`a${page}`, page === 3 ? "Product Engineer" : "Koch"),
        // Pages overlap at their edges; a posting read twice counts once.
        arbeitnowJob("shared", "Product Engineer"),
      ],
      links: { next: `${ARBEITNOW}?page=${page + 1}` },
    }
  })
  const jobs = await search("arbeitnow", ["Product Engineer"])
  assert.equal(asked.length, 3)
  assert.deepEqual(jobs.map((j) => j.id).sort(), [
    "arbeitnow:a3",
    "arbeitnow:shared",
  ])
})

test("Arbeitnow follows no next link that leaves its API", async () => {
  const asked = fakeBoard(() => ({
    data: [arbeitnowJob("a", "Product Engineer")],
    links: { next: "https://elsewhere.example/api?page=2" },
  }))
  await search("arbeitnow", ["Product Engineer"])
  assert.equal(asked.length, 1)
})
