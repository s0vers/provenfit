import { beforeEach, expect, test, vi } from "vitest"

import { query } from "@/lib/db/client"
import { boardFromLink } from "@/lib/jobs/boards/connect"
import { parseBoardList } from "@/lib/jobs/boards/list"
import { refreshBoards } from "@/lib/jobs/boards/refresh"
import * as http from "@/lib/jobs/http"
import { callTool } from "@/lib/tools"

const published = "2026-11-01T09:00:00.000Z"

// What each board system answers, keyed by the start of the address asked for. Any other address fails.
const answers: Record<string, unknown> = {
  "https://boards-api.greenhouse.io/v1/boards/quillstack/jobs/501": {
    content:
      "&lt;p&gt;Own our design system.&lt;/p&gt;&lt;ul&gt;&lt;li&gt;React&lt;/li&gt;&lt;/ul&gt;",
  },
  "https://boards-api.greenhouse.io/v1/boards/quillstack/jobs": {
    jobs: [
      {
        id: 501,
        title: " Senior Frontend Engineer ",
        absolute_url: "https://boards.greenhouse.io/quillstack/jobs/501",
        location: { name: "Remote - US" },
        first_published: published,
      },
      { id: 502, title: "Account Executive", absolute_url: "https://x", location: { name: "NYC" } },
    ],
  },
  "https://api.lever.co/v0/postings/lumen/9a": {
    descriptionPlain: "Build the ledger UI.",
    lists: [{ text: "You have", content: "<li>TypeScript</li>" }],
    additionalPlain: "",
  },
  "https://api.lever.co/v0/postings/lumen?mode=json": [
    {
      id: "9a",
      text: "Front-end Developer",
      hostedUrl: "https://jobs.lever.co/lumen/9a",
      createdAt: Date.parse(published),
      workplaceType: "remote",
      categories: { allLocations: ["Toronto", "Berlin"] },
    },
  ],
  "https://api.ashbyhq.com/posting-api/job-board/Otter%20Vale": {
    jobs: [
      {
        id: "j1",
        title: "Frontend Engineer",
        jobUrl: "https://jobs.ashbyhq.com/Otter%20Vale/j1",
        location: "London",
        secondaryLocations: [{ location: "Lisbon" }],
        isRemote: false,
        publishedAt: published,
        descriptionPlain: "Ship the storefront.",
      },
      { id: "j2", title: "Frontend Engineer (unlisted)", jobUrl: "https://x", isListed: false },
    ],
  },
}

function answerBoards() {
  return vi.spyOn(http, "getJson").mockImplementation(async (url: string) => {
    const key = Object.keys(answers).find((start) => url.startsWith(start))
    if (!key) throw new Error("HTTP 404")
    return answers[key] as never
  })
}

beforeEach(async () => {
  vi.restoreAllMocks()
  await query("truncate boards cascade")
})

test("a board is recognised from a careers link, a posting link or an embedded board", () => {
  expect(boardFromLink("https://boards.greenhouse.io/quillstack")).toEqual({
    system: "greenhouse",
    slug: "quillstack",
  })
  expect(boardFromLink("https://job-boards.greenhouse.io/quillstack/jobs/501?gh_src=x")).toEqual({
    system: "greenhouse",
    slug: "quillstack",
  })
  expect(boardFromLink("https://boards.greenhouse.io/embed/job_board?for=quillstack&b=1")).toEqual({
    system: "greenhouse",
    slug: "quillstack",
  })
  expect(boardFromLink("https://jobs.lever.co/lumen/9a/apply")).toEqual({
    system: "lever",
    slug: "lumen",
  })
  expect(boardFromLink("https://jobs.ashbyhq.com/Otter%20Vale")).toEqual({
    system: "ashby",
    slug: "Otter Vale",
  })
  expect(boardFromLink("https://example.com/careers")).toBeNull()
  expect(boardFromLink("https://jobs.lever.co/%E0%A4%A")).toBeNull()
})

test("the committed list reads quoted names and falls back to the slug", () => {
  expect(parseBoardList('slug,name\nacme,"Acme, Inc. ""Labs"""\nbare,\n\n')).toEqual([
    { slug: "acme", name: 'Acme, Inc. "Labs"' },
    { slug: "bare", name: "bare" },
  ])
})

test("connecting a board reads it at once, and a link that is no board is refused", async () => {
  answerBoards()
  expect(
    await callTool("connect_board", { link: "https://boards.greenhouse.io/quillstack" }),
  ).toEqual({ system: "greenhouse", slug: "quillstack", name: "quillstack", postings: 2 })
  await expect(callTool("connect_board", { link: "https://example.com/careers" })).rejects.toThrow(
    "not a Greenhouse, Lever or Ashby",
  )
  await expect(
    callTool("connect_board", { link: "https://jobs.lever.co/nobody-home" }),
  ).rejects.toThrow("No Lever board answers")
  const rows = await query("select system, slug, connected, job_count from boards")
  expect(rows).toEqual([
    { system: "greenhouse", slug: "quillstack", connected: true, job_count: 2 },
  ])
})

test("a search finds matching jobs on connected boards from all three systems, with descriptions", async () => {
  const getJson = answerBoards()
  for (const link of [
    "https://boards.greenhouse.io/quillstack",
    "https://jobs.lever.co/lumen",
    "https://jobs.ashbyhq.com/Otter%20Vale",
  ])
    await callTool("connect_board", { link })

  const search = () =>
    callTool("search_jobs", { titles: ["Frontend Engineer"], sources: ["companies"] })
  const { postings, failed } = await search()
  expect(failed).toEqual([])
  expect(
    postings
      .map((found) => [
        found.externalId,
        found.title,
        found.location,
        found.remote,
        found.description,
      ])
      .sort(),
  ).toEqual([
    ["ashby:Otter Vale:j1", "Frontend Engineer", "London, Lisbon", false, "Ship the storefront."],
    [
      "greenhouse:quillstack:501",
      "Senior Frontend Engineer",
      "Remote - US",
      true,
      "Own our design system.\n- React",
    ],
    [
      "lever:lumen:9a",
      "Front-end Developer",
      "Toronto, Berlin",
      true,
      "Build the ledger UI.\nYou have\n- TypeScript",
    ],
  ])

  // Descriptions are stored with the listing, so a second search asks the boards for nothing.
  const asked = getJson.mock.calls.length
  expect((await search()).postings).toHaveLength(3)
  expect(getJson.mock.calls.length).toBe(asked)
})

test("a refresh reads due boards, connected ones first, and a board that fails keeps no listings", async () => {
  answerBoards()
  await callTool("connect_board", { link: "https://jobs.lever.co/lumen" })
  // Make the connected board due again and its API fail.
  await query("update boards set checked_at = now() - interval '2 days'")
  delete answers["https://api.lever.co/v0/postings/lumen?mode=json"]

  const summary = await refreshBoards({ limit: 3, atOnce: 1 })
  expect(summary).toMatchObject({ checked: 0, failed: 3, remaining: 0 })
  const [lumen] = await query(
    "select job_count, error, checked_at > now() - interval '1 minute' as fresh from boards where slug = 'lumen'",
  )
  expect(lumen).toEqual({ job_count: null, error: "HTTP 404", fresh: true })
  const [{ count }] = await query<{ count: string }>("select count(*) from board_postings")
  expect(count).toBe("0")
  // The committed lists were loaded on the way.
  const [{ listed }] = await query<{ listed: number }>("select count(*)::int as listed from boards")
  expect(listed).toBeGreaterThan(10_000)
})
