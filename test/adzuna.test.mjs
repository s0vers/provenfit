import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { afterEach, beforeEach, test } from "node:test"

import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"

import { SourceCredit } from "@/components/source-credit"
import { defaultSources, sourceInfo, sourceIds, sourceLink } from "@/lib/domain"
import { adzunaLocation } from "@/lib/jobs/adzuna"
import { checkPosting } from "@/lib/jobs/liveness"
import { jobSources } from "@/lib/jobs/sources"

// Hand-built from Adzuna's documented response format, not recorded: no key was available. Swap in a recording once
// one is (see the fixture's "__fixture" note).
const SEARCH = JSON.parse(
  readFileSync(
    new URL("./fixtures/adzuna/search.json", import.meta.url),
    "utf8"
  )
)

const realFetch = globalThis.fetch
let keys = 0
beforeEach(() => {
  // A fresh key per test, so no test reads another's cached answer.
  process.env.ADZUNA_APP_ID = "test-id"
  process.env.ADZUNA_APP_KEY = `test-key-${++keys}`
})
afterEach(() => {
  globalThis.fetch = realFetch
  delete process.env.ADZUNA_APP_ID
  delete process.env.ADZUNA_APP_KEY
})

/** Adzuna, faked: `answer` gives the search page for a request URL. Returns every URL asked for. */
function fakeAdzuna(answer = () => SEARCH) {
  const asked = []
  globalThis.fetch = async (input) => {
    const url = new URL(String(input))
    asked.push(url)
    if (url.host === "api.adzuna.com") return Response.json(answer(url))
    return new Response("not Adzuna", { status: 500 })
  }
  return asked
}

const BRITAIN = {
  country: "united kingdom",
  places: ["london", "united kingdom"],
  regions: ["europe"],
}
const search = (
  titles,
  { home = BRITAIN, location = "", onlyEligible = true } = {}
) =>
  jobSources.adzuna.fetch({
    titles,
    criteria: { onlyEligible, location },
    home,
  })

test("Adzuna makes no request without both halves of a key", async () => {
  const asked = fakeAdzuna()
  delete process.env.ADZUNA_APP_KEY
  assert.deepEqual(await search(["Platform Engineer"]), [])
  process.env.ADZUNA_APP_KEY = "set"
  delete process.env.ADZUNA_APP_ID
  assert.deepEqual(await search(["Platform Engineer"]), [])
  assert.deepEqual(asked, [])
})

test("Adzuna searches the candidate's country for each title, with the place the search names", async () => {
  const asked = fakeAdzuna()
  const jobs = await search(["Platform Engineer"], { location: "London" })
  assert.equal(asked.length, 1)
  const [url] = asked
  assert.equal(url.pathname, "/v1/api/jobs/gb/search/1")
  assert.equal(url.searchParams.get("what"), "Platform Engineer")
  assert.equal(url.searchParams.get("where"), "London")
  assert.equal(url.searchParams.get("distance"), "30")
  assert.equal(url.searchParams.get("results_per_page"), "50")
  assert.equal(url.searchParams.get("app_id"), "test-id")
  // The Sales Assistant ad mentions the title only in its description.
  assert.deepEqual(
    jobs.map((j) => j.id),
    ["adzuna:4100000001", "adzuna:4100000002", "adzuna:4100000004"]
  )
})

test("Adzuna leaves out where when the search names no place", async () => {
  const asked = fakeAdzuna()
  await search(["Site Reliability Engineer"], { location: "Remote" })
  assert.equal(asked[0].searchParams.has("where"), false)
  assert.equal(asked[0].searchParams.has("distance"), false)
})

test("Adzuna makes no request for a candidate outside its countries, whatever the eligibility filter", async () => {
  const asked = fakeAdzuna()
  const bangladesh = {
    country: "bangladesh",
    places: ["dhaka", "bangladesh"],
    regions: ["asia"],
  }
  assert.deepEqual(await search(["Data Engineer"], { home: bangladesh }), [])
  assert.deepEqual(
    await search(["Data Engineer"], { home: bangladesh, onlyEligible: false }),
    []
  )
  assert.deepEqual(await search(["Data Engineer"], { home: null }), [])
  assert.deepEqual(asked, [])
})

test("Adzuna searches a covered country other than Britain under its own code", async () => {
  const asked = fakeAdzuna(() => ({ count: 0, results: [] }))
  const germany = { country: "germany", places: ["germany"], regions: [] }
  await search(["Backend Engineer"], { home: germany })
  assert.equal(asked[0].pathname, "/v1/api/jobs/de/search/1")
})

test("An Adzuna ad reads as a posting with its place, company, snippet and redirect link", async () => {
  fakeAdzuna()
  const jobs = await search(["Platform Engineer"])
  const [office, remote, manchester] = jobs
  assert.deepEqual(office, {
    id: "adzuna:4100000001",
    source: "adzuna",
    title: "Senior Platform Engineer",
    company: "Company 1 Ltd",
    location: "Marlow, Buckinghamshire, United Kingdom",
    remote: false,
    url: "https://www.adzuna.co.uk/jobs/land/ad/4100000001?se=fixture&utm_medium=api&utm_source=fixture&v=FIXTURE1",
    description:
      "We run the platform behind our logistics apps. You will own the Kubernetes clusters, CI pipelines and the on-call rota ...",
    tags: ["IT Jobs", "Full time", "Permanent"],
    salary: "GBP 60,000 to 75,000",
    postedAt: "2026-10-20T09:15:00.000Z",
  })
  assert.equal(remote.remote, true)
  // A predicted salary is an Adzuna Jobsworth estimate, which is not shown.
  assert.equal(remote.salary, "")
  assert.deepEqual(remote.tags, ["IT Jobs", "Contract"])
  // With no display name, the area is read from the town up; "England" already names the country.
  assert.equal(
    manchester.location,
    "Manchester, Greater Manchester, North West England"
  )
  assert.equal(manchester.salary, "GBP 55,000")
})

test("Adzuna reads a title's next page only while the last one matched, up to two pages", async () => {
  const matching = Array.from({ length: 50 }, (_, i) => ({
    ...SEARCH.results[3],
    id: `52000${String(i).padStart(4, "0")}`,
  }))
  const pages = []
  fakeAdzuna((url) => {
    pages.push(url.pathname.split("/").at(-1))
    return { count: 5000, results: matching }
  })
  await search(["Platform Engineer"])
  assert.deepEqual(pages, ["1", "2"])

  pages.length = 0
  fakeAdzuna((url) => {
    pages.push(url.pathname.split("/").at(-1))
    return { count: 5000, results: [SEARCH.results[2]] }
  })
  await search(["Sales Engineer"])
  assert.deepEqual(pages, ["1"])

  pages.length = 0
  fakeAdzuna((url) => {
    pages.push(url.pathname.split("/").at(-1))
    return { count: 40, results: matching.slice(0, 40) }
  })
  await search(["Cloud Platform Engineer"])
  assert.deepEqual(pages, ["1"])
})

test("Adzuna searches titles that differ only in seniority once", async () => {
  const asked = fakeAdzuna(() => ({ count: 0, results: [] }))
  await search(["Senior QA Engineer", "QA Engineer", "Test Engineer"])
  assert.deepEqual(
    asked.map((u) => u.searchParams.get("what")),
    ["QA Engineer", "Test Engineer"]
  )
})

test("Adzuna names a refused key, and fails only when every title failed", async () => {
  globalThis.fetch = async () => new Response("{}", { status: 410 })
  await assert.rejects(
    search(["Mobile Engineer"]),
    /Adzuna turned down the key in ADZUNA_APP_ID and ADZUNA_APP_KEY/
  )
  let calls = 0
  globalThis.fetch = async () =>
    ++calls === 1
      ? new Response("down", { status: 503 })
      : Response.json({ count: 1, results: [SEARCH.results[3]] })
  const jobs = await search(["Android Engineer", "Platform Engineer"])
  assert.deepEqual(
    jobs.map((j) => j.id),
    ["adzuna:4100000004"]
  )
})

test("An Adzuna place names its country unless it names one already", () => {
  const at = (location) => adzunaLocation("GB", { location })
  assert.equal(
    at({ display_name: "Marlow, Buckinghamshire" }),
    "Marlow, Buckinghamshire, United Kingdom"
  )
  assert.equal(at({ display_name: "London, UK" }), "London, UK")
  assert.equal(
    at({ area: ["UK", "Scotland", "Edinburgh"] }),
    "Edinburgh, Scotland, United Kingdom"
  )
  assert.equal(at({ area: ["UK"] }), "United Kingdom")
  assert.equal(at(undefined), "United Kingdom")
  assert.equal(
    adzunaLocation("DE", { location: { display_name: "Berlin" } }),
    "Berlin, Germany"
  )
})

test("A new search leaves Adzuna unticked", () => {
  assert.ok(sourceIds.includes("adzuna"))
  assert.ok(!defaultSources(true).includes("adzuna"))
  assert.ok(!defaultSources(false).includes("adzuna"))
})

test("Every Adzuna posting credits Adzuna, linked to the local Adzuna site", () => {
  const ad = {
    source: "adzuna",
    url: "https://www.adzuna.co.uk/jobs/land/ad/4100000001?v=FIXTURE1",
  }
  assert.equal(sourceLink(ad), "https://www.adzuna.co.uk")
  // The docs' example links over http and without www.
  assert.equal(
    sourceLink({ source: "adzuna", url: "http://adzuna.co.uk/jobs/land/ad/1" }),
    "https://adzuna.co.uk"
  )
  assert.equal(
    sourceLink({ source: "adzuna", url: "https://example.com/job" }),
    "https://www.adzuna.com"
  )
  const html = renderToStaticMarkup(createElement(SourceCredit, { job: ad }))
  assert.match(html, /<a href="https:\/\/www\.adzuna\.co\.uk"[^>]*>Adzuna<\/a>/)
  assert.match(html, /h-\[23px\]/)
  assert.match(html, /min-w-\[116px\]/)
  // Boards that ask only for a link on the open posting get no label in lists.
  for (const id of sourceIds.filter((s) => s !== "adzuna"))
    assert.equal(
      renderToStaticMarkup(
        createElement(SourceCredit, { job: { source: id, url: "" } })
      ),
      ""
    )
  assert.equal(sourceInfo.adzuna.label, "Adzuna")
})

test("An Adzuna posting is checked through its redirect, never the employer's page", async () => {
  const asked = []
  const answers = {
    4100000011: new Response(null, {
      status: 302,
      headers: { location: "https://careers.example.com/jobs/123" },
    }),
    4100000012: new Response(null, { status: 404 }),
    4100000013: new Response(null, {
      status: 302,
      headers: { location: "https://www.adzuna.co.uk/jobs" },
    }),
  }
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input))
    asked.push({
      url: url.href,
      method: init?.method,
      redirect: init?.redirect,
    })
    return answers[url.pathname.split("/").at(-1)]
  }
  const check = (id) =>
    checkPosting(`https://www.adzuna.co.uk/jobs/land/ad/${id}?v=X`)
  assert.equal((await check("4100000011")).status, "open")
  assert.deepEqual(await check("4100000012"), {
    status: "closed",
    reason: "Adzuna no longer lists it",
  })
  assert.deepEqual(await check("4100000013"), {
    status: "closed",
    reason: "Adzuna redirects to /jobs",
  })
  assert.ok(asked.every((a) => a.url.startsWith("https://www.adzuna.co.uk/")))
  assert.ok(asked.every((a) => a.method === "HEAD" && a.redirect === "manual"))
})
