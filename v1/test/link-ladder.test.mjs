import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"

import { boardFor } from "@/lib/jobs/boards"
import { jobPostingFromJsonLd } from "@/lib/jobs/json-ld"
import { readLink, unreadableMessage } from "@/lib/jobs/link-ladder"
import { readPastedJob } from "@/lib/jobs/pasted"
import { isComplete } from "@/lib/jobs/posting-fields"
import { PrivateAddressError } from "@/lib/jobs/public-fetch"

// Saved from the live boards in October 2026, with long descriptions cut short.
const fixture = (name) =>
  readFileSync(new URL(`./fixtures/links/${name}`, import.meta.url), "utf8")
const json = (name) => JSON.parse(fixture(name))
const jsonLd = (html, page) => jobPostingFromJsonLd(html, page)?.posting ?? null

/** The ladder's network, faked: API answers by URL, one page result, and a count of page fetches. */
function fakeIo(answers, page) {
  const io = {
    asked: [],
    pageFetches: 0,
    render: null,
    json: async (url) => {
      io.asked.push(url)
      if (!(url in answers)) throw new Error(`HTTP 404 for ${url}`)
      return answers[url]
    },
    fetchPage: async (url) => {
      io.pageFetches++
      if (page instanceof Error) throw page
      return typeof page === "string" ? { url, html: page } : page
    },
  }
  return io
}

const DISCORD = "https://job-boards.greenhouse.io/discord/jobs/8806482002"
const DISCORD_API = "https://boards-api.greenhouse.io/v1/boards/discord/jobs/8806482002"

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
  const posting = jsonLd(fixture("channable-page.html"))
  assert.equal(posting.title, "Senior Engineering Manager - Core")
  assert.equal(posting.company, "Channable")
  assert.equal(posting.location, "Utrecht, UT, NL")
  assert.equal(posting.salary, "EUR 100,000–120,000 a year")
  assert.equal(posting.postedAt, "2026-10-22T00:00:00.000Z")
  assert.doesNotMatch(posting.description, /<span/)
  assert.ok(isComplete(posting))
  assert.ok(isComplete(jsonLd(fixture("jobvite-page.html"))))
})

test("JSON-LD in @graph, with raw line breaks and a comment wrapper, still reads", () => {
  const posting = jsonLd(fixture("graph-page.html"))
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
  assert.equal(jsonLd(fixture("airbnb-gh-jid.html")), null)
  assert.equal(jsonLd("<script type='application/ld+json'>{bad"), null)
  const workday = jsonLd(fixture("workday-page.html"))
  assert.equal(workday.title, "Senior Linux Systems Engineer - EDA Infrastructure")
  assert.equal(workday.remote, true)
})

test("an unclosed script tag does not hide the JSON-LD before it", () => {
  const html = `${fixture("channable-page.html")}<script>${"<".repeat(50_000)}`
  assert.equal(jsonLd(html).company, "Channable")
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

test("readLink returns a complete board answer and never fetches the page", async () => {
  const io = fakeIo({ [DISCORD_API]: json("greenhouse-job.json") }, "<html></html>")
  const read = await readLink(DISCORD, io)
  assert.equal(read.rung, "Greenhouse API")
  assert.equal(read.posting.company, "Discord")
  assert.equal(io.pageFetches, 0)
})

test("a failed board read falls back to the page's JSON-LD, which skips the model", async () => {
  const io = fakeIo({}, fixture("channable-page.html"))
  const read = await readLink("https://jobs.ashbyhq.com/acme/d3bc1ced-3ce4-4086-a050-555055dbb1ff", io)
  assert.equal(read.rung, "JSON-LD")
  assert.ok(isComplete(read.posting))
})

test("when every rung fails, the message names each and a non-JSON answer reads as no posting data", async () => {
  const io = fakeIo({}, { reason: "HTTP 403, the site turns scripts away" })
  io.json = async () => {
    throw new SyntaxError("Unexpected token '<'")
  }
  await assert.rejects(
    readLink("https://jobs.ashbyhq.com/acme/d3bc1ced-3ce4-4086-a050-555055dbb1ff", io),
    {
      name: "Error",
      message: [
        "Provenfit could not read that posting.",
        "Ashby API: it did not answer with posting data.",
        "Page: HTTP 403, the site turns scripts away.",
        "Paste the posting's text instead.",
      ].join("\n"),
    }
  )
})

test("a ?gh_jid= link fetches its page once for the board lookup and the page rung", async () => {
  const io = fakeIo({}, fixture("airbnb-gh-jid.html"))
  await assert.rejects(readLink("https://careers.airbnb.com/positions/1?gh_jid=1", io), /Page: it loaded/)
  assert.equal(io.pageFetches, 1)
  assert.deepEqual(io.asked, [
    "https://boards-api.greenhouse.io/v1/boards/airbnb/jobs/1",
  ])
})

test("a page that names many Greenhouse boards is held to its first three, then the domain", async () => {
  const embeds = Array.from(
    { length: 10 },
    (_, i) => `<script src="https://boards.greenhouse.io/embed/job_board/js?for=board${i}"></script>`
  ).join("")
  const io = fakeIo({}, `<html>${embeds}</html>`)
  await assert.rejects(readLink("https://careers.acme.com/jobs?gh_jid=1", io))
  assert.deepEqual(
    io.asked.map((u) => u.split("/")[5]),
    ["board0", "board1", "board2", "acme"]
  )
})

test("a private address found while reading the page is rethrown, not reported as a rung", async () => {
  for (const url of ["https://careers.acme.com/jobs?gh_jid=1", "https://acme.example/jobs/1"])
    await assert.rejects(readLink(url, fakeIo({}, new PrivateAddressError())), PrivateAddressError)
})

test("a Workable short link gets the board API of the page it redirects to", async () => {
  assert.equal(boardFor("https://apply.workable.com/j/DB4D7C0EC8"), null)
  const io = fakeIo(
    {
      "https://apply.workable.com/api/v2/accounts/huggingface/jobs/DB4D7C0EC8": json("workable-job.json"),
      "https://apply.workable.com/api/v1/accounts/huggingface": json("workable-account.json"),
    },
    { url: new URL("https://apply.workable.com/huggingface/j/DB4D7C0EC8"), html: "<html></html>" }
  )
  const read = await readLink("https://apply.workable.com/j/DB4D7C0EC8", io)
  assert.equal(read.rung, "Workable API")
  assert.equal(read.posting.company, "Hugging Face")
})

test("a stated description is held to the page text limit", async () => {
  const job = { ...json("greenhouse-job.json"), content: "x ".repeat(40_000) }
  const read = await readLink(DISCORD, fakeIo({ [DISCORD_API]: job }, null))
  assert.equal(read.posting.description.length, 30_000)
  assert.ok(read.text.length < 30_200)
})

test("JSON-LD whose validThrough has passed goes to the model as page text", async () => {
  const closed = fixture("graph-page.html").replace(
    '"title":"Platform Engineer",',
    '"title":"Platform Engineer","validThrough":"2020-01-01",'
  )
  assert.equal(jobPostingFromJsonLd(closed).closed, true)
  assert.equal(jobPostingFromJsonLd(fixture("graph-page.html")).closed, false)
  const read = await readLink("https://example.com/jobs/1", fakeIo({}, closed))
  assert.equal(read.rung, "Page text")
  assert.equal(read.posting, null)
})

test("with several JobPostings, the one whose url is the page wins, in any spelling of the type", () => {
  const job = (type, title, url, words) =>
    `<script type="application/ld+json">${JSON.stringify({
      "@type": type,
      title,
      url,
      description: "word ".repeat(words),
    })}</script>`
  const html =
    job("https://schema.org/JobPosting", "Related role", "https://acme.example/jobs/2", 500) +
    job("schema:JobPosting", "This role", "/jobs/1/", 100)
  assert.equal(jsonLd(html, new URL("https://acme.example/jobs/1")).title, "This role")
  assert.equal(jsonLd(html).title, "Related role", "without the page, the longest wins")
})

test("readPastedJob returns a stated posting without calling the model", async () => {
  const job = await readPastedJob(
    { kind: "link", url: DISCORD },
    "trace",
    fakeIo({ [DISCORD_API]: json("greenhouse-job.json") }, null)
  )
  assert.equal(job.company, "Discord")
  assert.equal(job.source, "pasted")
  assert.equal(job.url, DISCORD)
  assert.match(job.id, /^pasted-[0-9a-f]{24}$/)
  assert.deepEqual(job.tags, [])
})
