import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { afterEach, test } from "node:test"

import { defaultSources } from "@/lib/domain"
import { bdjobsFields } from "@/lib/jobs/bdjobs"
import { checkPosting } from "@/lib/jobs/liveness"
import { readLink } from "@/lib/jobs/link-ladder"
import { jobSources } from "@/lib/jobs/sources"

// Recorded from BDJobs' APIs in October 2026, with names and long text replaced.
const fixture = (name) =>
  JSON.parse(
    readFileSync(new URL(`./fixtures/bdjobs/${name}`, import.meta.url), "utf8")
  )
const SEARCH = fixture("search.json")
const DETAILS = fixture("details.json")
const NOT_FOUND = fixture("not-found.json")

const detailsOf = (id, change = {}) => ({
  ...DETAILS,
  data: [{ ...DETAILS.data[0], JobId: id, ...change }],
})

const realFetch = globalThis.fetch
afterEach(() => {
  globalThis.fetch = realFetch
})

/** BDJobs, faked: the search page for any keyword, details by job id, and every URL asked for. */
function fakeBdjobs({ search = () => SEARCH, details = {} } = {}) {
  const asked = []
  globalThis.fetch = async (input) => {
    const url = new URL(String(input))
    asked.push(url.href)
    if (url.host === "api.bdjobs.com")
      return Response.json(search(url.searchParams.get("keyword")))
    if (url.host === "gateway.bdjobs.com")
      return Response.json(details[url.searchParams.get("jobId")] ?? NOT_FOUND)
    return new Response("not BDJobs", { status: 500 })
  }
  return asked
}

const BANGLADESH = {
  country: "bangladesh",
  places: ["dhaka", "bangladesh"],
  regions: ["asia"],
}
const search = (titles, home = BANGLADESH, onlyEligible = true) =>
  jobSources.bdjobs.fetch({ titles, criteria: { onlyEligible }, home })

test("BDJobs reads the open postings whose title matches, with their place in Bangladesh", async () => {
  const asked = fakeBdjobs({
    details: {
      1000001: detailsOf("1000001"),
      1000004: detailsOf("1000004", {
        JobTitle: "Full-Stack Developer (Remote)",
        JobLocation: "Anywhere in Bangladesh",
        JobWorkPlace: "Work from home",
      }),
    },
  })
  const jobs = await search(["Full-Stack Engineer"])
  // 1000002 is another title, 1000003's deadline passed, and 1000005 is no longer listed.
  assert.deepEqual(
    jobs.map((j) => j.id),
    ["bdjobs:1000001", "bdjobs:1000004"]
  )
  const [office, home] = jobs
  assert.equal(office.location, "Dhaka, Bangladesh")
  assert.equal(office.remote, false)
  assert.equal(office.url, "https://bdjobs.com/h/details/1000001")
  assert.equal(office.salary, "Tk. 80000 - 120000 (Monthly)")
  assert.deepEqual(office.tags, ["Node.js", "React", "TypeScript"])
  assert.equal(office.postedAt, "2026-10-20T06:00:00.000Z")
  assert.match(office.description, /We build web apps/)
  assert.match(office.description, /Experience\n- At least 3 years/)
  assert.equal(home.location, "Anywhere in Bangladesh")
  assert.equal(home.remote, true)
  assert.ok(asked.every((url) => !url.startsWith("https://bdjobs.com/")))
})

test("A new search leaves BDJobs unticked, whoever the candidate is", () => {
  // The default does not read the candidate's home, so a candidate in Bangladesh gets it off too.
  assert.ok(!defaultSources(true).includes("bdjobs"))
  assert.ok(!defaultSources(false).includes("bdjobs"))
  assert.ok(defaultSources(true).includes("web"))
  assert.ok(!defaultSources(false).includes("web"))
})

test("BDJobs is not searched for a candidate who lives elsewhere while only eligible jobs are shown", async () => {
  const asked = fakeBdjobs()
  const germany = { country: "germany", places: ["germany"], regions: [] }
  assert.deepEqual(await search(["Data Engineer"], germany), [])
  assert.deepEqual(await search(["Data Engineer"], null), [])
  assert.deepEqual(asked, [])
})

test("BDJobs is searched for anyone who turns off the eligibility filter", async () => {
  const asked = fakeBdjobs({ search: () => ({ data: [], common: null }) })
  await search(["Platform Engineer"], null, false)
  assert.equal(asked.length, 1)
})

test("BDJobs searches titles that differ only in seniority once", async () => {
  const keywords = []
  fakeBdjobs({
    search: (keyword) => {
      keywords.push(keyword)
      return { data: [], common: { totalpages: 0 } }
    },
  })
  await search([
    "Senior QA Engineer",
    "QA Engineer",
    "Test Automation Engineer",
  ])
  assert.deepEqual(keywords, ["QA Engineer", "Test Automation Engineer"])
})

test("BDJobs fails only when every title's search failed", async () => {
  globalThis.fetch = async () => new Response("down", { status: 503 })
  await assert.rejects(search(["Mobile Engineer"]), /HTTP 503/)
})

test("A BDJobs posting abroad keeps its country", () => {
  const job = DETAILS.data[0]
  assert.equal(bdjobsFields({ ...job, JobLocation: "Samoa" }).location, "Samoa")
  assert.equal(bdjobsFields({ ...job, JobLocation: "" }).location, "Bangladesh")
  assert.equal(
    bdjobsFields({ ...job, JobSalaryRangeText: "Negotiable" }).salary,
    ""
  )
})

test("A BDJobs posting is checked through the API, never its page", async () => {
  const asked = fakeBdjobs({
    details: {
      1000011: detailsOf("1000011"),
      1000012: detailsOf("1000012", { DeadlineDB: "2020-01-01" }),
    },
  })
  const check = (id) => checkPosting(`https://bdjobs.com/h/details/${id}`)
  assert.equal((await check("1000011")).status, "open")
  assert.deepEqual(await check("1000012"), {
    status: "closed",
    reason: "its deadline has passed",
  })
  assert.deepEqual(await check("1000013"), {
    status: "closed",
    reason: "BDJobs no longer lists it",
  })
  assert.ok(asked.every((url) => url.startsWith("https://gateway.bdjobs.com/")))
})

test("A pasted BDJobs link is read from the API without loading the page", async () => {
  let pageFetches = 0
  const read = await readLink("https://bdjobs.com/h/details/1000001", {
    json: async (url) => {
      assert.match(url, /^https:\/\/gateway\.bdjobs\.com\/.*jobId=1000001/)
      return DETAILS
    },
    fetchPage: async () => {
      pageFetches++
      throw new Error("the page is not read")
    },
    render: null,
  })
  assert.equal(read.rung, "BDJobs API")
  assert.equal(read.posting.company, "Company 1 Ltd.")
  assert.equal(read.posting.location, "Dhaka, Bangladesh")
  assert.equal(pageFetches, 0)
})
