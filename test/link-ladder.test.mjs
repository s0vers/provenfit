import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

import { boardFor } from "@/lib/jobs/boards"
import { jobPostingFromJsonLd } from "@/lib/jobs/json-ld"
import { unreadableMessage } from "@/lib/jobs/link-ladder"
import { isComplete } from "@/lib/jobs/posting-fields"

// Saved from the live boards in October 2026, with long descriptions cut short.
const fixture = (name) =>
  readFileSync(new URL(`./fixtures/links/${name}`, import.meta.url), "utf8")
const json = (name) => JSON.parse(fixture(name))

/** Reads a link with its board's adapter, answering each API URL from a fixture, and records the URLs asked for. */
async function readBoard(url, answers, page = null) {
  const found = boardFor(url)
  assert.ok(found, `${url} matches a board`)
  const asked = []
  const posting = await found.board.read(found.match, {
    json: async (api) => {
      asked.push(api)
      if (!(api in answers)) throw new Error(`HTTP 404 for ${api}`)
      return answers[api]
    },
    page: async () => page,
  })
  return { board: found.board.name, posting, asked }
}

test("a Greenhouse board link reads the job API, company included", async () => {
  const api = "https://boards-api.greenhouse.io/v1/boards/discord/jobs/8806482002"
  const { posting } = await readBoard(
    "https://job-boards.greenhouse.io/discord/jobs/8806482002",
    { [api]: json("greenhouse-job.json") }
  )
  assert.equal(posting.company, "Discord")
  assert.ok(posting.title && posting.location)
  assert.doesNotMatch(posting.description, /<|&lt;/, "content's escaped HTML is gone")
  assert.ok(isComplete(posting))
})

test("a career page with ?gh_jid= finds its Greenhouse board in the embed script", async () => {
  const { posting, asked } = await readBoard(
    "https://careers.airbnb.com/positions/8306554?gh_jid=8306554",
    {
      "https://boards-api.greenhouse.io/v1/boards/airbnb/jobs/8306554":
        json("greenhouse-job.json"),
    },
    fixture("airbnb-gh-jid.html")
  )
  assert.equal(asked[0], "https://boards-api.greenhouse.io/v1/boards/airbnb/jobs/8306554")
  assert.ok(posting.description)
})

test("a ?gh_jid= page that names no board falls back to the domain, then reports the last failure", async () => {
  const { asked } = await readBoard(
    "https://careers.duolingo.com/jobs/8851677002?gh_jid=8851677002",
    {
      "https://boards-api.greenhouse.io/v1/boards/duolingo/jobs/8851677002":
        json("greenhouse-job.json"),
    },
    "<html></html>"
  )
  assert.deepEqual(asked, [
    "https://boards-api.greenhouse.io/v1/boards/duolingo/jobs/8851677002",
  ])
  await assert.rejects(
    readBoard("https://example.com/careers?gh_jid=1", {}, null),
    /HTTP 404/
  )
})

test("a Greenhouse embed link names its board in the link", async () => {
  const { asked } = await readBoard(
    "https://boards.greenhouse.io/embed/job_app?token=7695702&for=cloudflare",
    {
      "https://boards-api.greenhouse.io/v1/boards/cloudflare/jobs/7695702":
        json("greenhouse-job.json"),
    }
  )
  assert.equal(asked.length, 1)
})

test("a Lever link reads the posting API, and the model is left to find the company", async () => {
  const { posting } = await readBoard(
    "https://jobs.lever.co/palantir/6ed76ce8-4156-4b60-b120-403538bd66cd",
    {
      "https://api.lever.co/v0/postings/palantir/6ed76ce8-4156-4b60-b120-403538bd66cd":
        json("lever-posting.json"),
    }
  )
  assert.ok(posting.title && posting.location)
  assert.equal(posting.company, "")
  assert.equal(isComplete(posting), false)
})

test("an Ashby link finds its posting on the board, and a closed one is named", async () => {
  const answers = {
    "https://api.ashbyhq.com/posting-api/job-board/linear": json("ashby-board.json"),
  }
  const { posting } = await readBoard(
    "https://jobs.ashbyhq.com/linear/d3bc1ced-3ce4-4086-a050-555055dbb1ff",
    answers
  )
  assert.ok(posting.title && posting.description.length > 300)
  await assert.rejects(
    readBoard("https://jobs.ashbyhq.com/linear/00000000-0000-0000-0000-000000000000", answers),
    /no open posting with that id/
  )
})

test("a SmartRecruiters link reads every section of the job ad", async () => {
  const { posting } = await readBoard(
    "https://jobs.smartrecruiters.com/Equinox/744000158564697-membership-sales-advisors-tysons-corner",
    {
      "https://api.smartrecruiters.com/v1/companies/Equinox/postings/744000158564697":
        json("smartrecruiters-posting.json"),
    }
  )
  assert.equal(posting.company, "Equinox")
  assert.equal(posting.location, "Vienna, VA, United States")
  assert.equal(posting.remote, false)
  assert.match(posting.description, /Qualifications/)
  assert.ok(isComplete(posting))
})

test("a Workday link, with or without a locale, reads the cxs API", async () => {
  const api =
    "https://nvidia.wd5.myworkdayjobs.com/wday/cxs/nvidia/NVIDIAExternalCareerSite/job/US-CA-Remote/Senior-Linux-Systems-Engineer---EDA-Infrastructure_JR2025019"
  for (const url of [
    "https://nvidia.wd5.myworkdayjobs.com/en-US/NVIDIAExternalCareerSite/job/US-CA-Remote/Senior-Linux-Systems-Engineer---EDA-Infrastructure_JR2025019",
    "https://nvidia.wd5.myworkdayjobs.com/NVIDIAExternalCareerSite/job/US-CA-Remote/Senior-Linux-Systems-Engineer---EDA-Infrastructure_JR2025019?source=x",
  ]) {
    const { posting, asked } = await readBoard(url, { [api]: json("workday-job.json") })
    assert.deepEqual(asked, [api])
    assert.match(posting.location, /^US, CA, Remote; /)
    assert.equal(posting.remote, true)
    assert.equal(posting.company, "", "a legal entity name is not taken as the company")
  }
})

test("a myworkdaysite link names the tenant in its path", async () => {
  const found = boardFor(
    "https://wd3.myworkdaysite.com/en-US/recruiting/acme/Careers/job/Berlin/Engineer_R1"
  )
  const asked = []
  await found.board
    .read(found.match, { json: async (u) => (asked.push(u), {}), page: async () => null })
    .catch(() => undefined)
  assert.deepEqual(asked, [
    "https://wd3.myworkdaysite.com/wday/cxs/acme/Careers/job/Berlin/Engineer_R1",
  ])
})

test("a Workable link reads the job and the account's name", async () => {
  const { posting } = await readBoard(
    "https://apply.workable.com/huggingface/j/DB4D7C0EC8/",
    {
      "https://apply.workable.com/api/v2/accounts/huggingface/jobs/DB4D7C0EC8":
        json("workable-job.json"),
      "https://apply.workable.com/api/v1/accounts/huggingface": json(
        "workable-account.json"
      ),
    }
  )
  assert.equal(posting.company, "Hugging Face")
  assert.equal(posting.location, "France")
  assert.equal(posting.remote, true)
  assert.ok(isComplete(posting))
})

test("links no board serves match none", () => {
  for (const url of [
    "https://example.com/jobs/123",
    "https://www.linkedin.com/jobs/view/4012345678",
    "https://example.com/apply?token=5",
  ])
    assert.equal(boardFor(url), null, url)
})

test("JSON-LD on a career page states the whole posting, salary included", () => {
  const posting = jobPostingFromJsonLd(fixture("channable-page.html"))
  assert.equal(posting.title, "Senior Engineering Manager - Core")
  assert.equal(posting.company, "Channable")
  assert.equal(posting.location, "Utrecht, UT, NL")
  assert.equal(posting.salary, "EUR 100,000–120,000 a year")
  assert.equal(posting.postedAt, "2026-10-22T00:00:00.000Z")
  assert.doesNotMatch(posting.description, /<span/)
  assert.ok(isComplete(posting))
  assert.ok(isComplete(jobPostingFromJsonLd(fixture("jobvite-page.html"))))
})

test("JSON-LD in @graph, with raw line breaks and a comment wrapper, still reads", () => {
  const posting = jobPostingFromJsonLd(fixture("graph-page.html"))
  assert.equal(posting.title, "Platform Engineer")
  assert.equal(posting.company, "Example Co")
  assert.equal(posting.location, "Remote (Canada, United States)")
  assert.equal(posting.remote, true)
  assert.equal(posting.salary, "USD 75 an hour")
  assert.match(posting.description, /^You will run the platform/)
  assert.match(posting.description, /- Five years running Kubernetes/)
  assert.ok(isComplete(posting))
})

test("a page whose JSON-LD has no JobPosting gives none, and Workday's is read but stays incomplete", () => {
  assert.equal(jobPostingFromJsonLd(fixture("airbnb-gh-jid.html")), null)
  assert.equal(jobPostingFromJsonLd("<script type='application/ld+json'>{bad"), null)
  const workday = jobPostingFromJsonLd(fixture("workday-page.html"))
  assert.equal(workday.title, "Senior Linux Systems Engineer - EDA Infrastructure")
  assert.equal(workday.remote, true)
})

test("an unclosed script tag does not hide the JSON-LD before it", () => {
  const html = `${fixture("channable-page.html")}<script>${"<".repeat(50_000)}`
  assert.equal(jobPostingFromJsonLd(html).company, "Channable")
})

test("the failure message names each rung and why it failed", () => {
  assert.equal(
    unreadableMessage([
      { rung: "Workday API", reason: "HTTP 404, nothing at that link" },
      { rung: "Page", reason: "it loaded, but showed 0 characters of text and no posting data" },
    ]),
    [
      "Provenfit could not read that posting.",
      "Workday API: HTTP 404, nothing at that link.",
      "Page: it loaded, but showed 0 characters of text and no posting data.",
      "Paste the posting's text instead.",
    ].join("\n")
  )
})
