import { beforeEach, expect, test, vi } from "vitest"

import { query } from "@/lib/db/client"
import * as http from "@/lib/jobs/http"
import { matchesTitle, titleWords } from "@/lib/jobs/titles"
import { callTool } from "@/lib/tools"

vi.mock("@/lib/knowledge/embed", () => ({
  dimensions: 768,
  embed: async (texts: string[]) => texts.map(() => [1, ...new Array<number>(767).fill(0)]),
}))

const description = "<p>Build our design system.</p><ul><li>React</li></ul>"

const boards: Record<string, unknown> = {
  "https://remotive.com/api/remote-jobs": {
    jobs: [
      {
        id: 11,
        url: "https://remotive.com/jobs/11",
        title: "Senior Frontend Engineer",
        company_name: "Quillstack",
        tags: ["react"],
        publication_date: "2026-11-01T09:00:00",
        candidate_required_location: "",
        description,
      },
      { id: 12, url: "x", title: "Account Executive", company_name: "Other", description: "" },
    ],
  },
  "https://himalayas.app/jobs/api/search": {
    jobs: [
      {
        title: "Front-end Developer",
        excerpt: "",
        companyName: "Lumen Ledger",
        minSalary: 90000,
        maxSalary: 120000,
        currency: "USD",
        locationRestrictions: ["Canada", "United States"],
        categories: ["design-systems"],
        description,
        pubDate: 1793000000,
        applicationLink: "https://himalayas.app/apply/7",
        guid: "https://himalayas.app/jobs/7",
      },
    ],
    offset: 0,
    totalCount: 1,
  },
  "https://jobicy.com/api/v2/remote-jobs": {
    jobs: [
      {
        id: 31,
        url: "https://jobicy.com/jobs/31",
        jobTitle: "Frontend Engineer &amp; Designer",
        companyName: "Ottervale",
        jobGeo: "APAC",
        jobExcerpt: "",
        jobDescription: description,
        pubDate: "2026-11-02 10:00:00",
      },
    ],
    hasMore: false,
  },
  "https://remoteok.com/api?tag=frontend": [{ legal: "terms" }],
  "https://remoteok.com/api?tag=engineer": [
    { legal: "terms" },
    {
      id: "41",
      date: "2026-11-03T00:00:00+00:00",
      company: "CafÃ© Labs",
      position: "Frontend Engineer",
      description,
      location: "",
      salary_min: 100000,
      url: "https://remoteok.com/jobs/41",
    },
    { id: "42", date: "", company: "Other", position: "Data Engineer", description: "", url: "x" },
  ],
}

function answerBoards(except: string[] = []) {
  vi.spyOn(http, "getJson").mockImplementation(async (url: string) => {
    const key = Object.keys(boards).find((start) => url.startsWith(start))
    if (!key || except.some((start) => url.startsWith(start))) throw new Error("HTTP 503")
    return boards[key] as never
  })
}

beforeEach(async () => {
  vi.restoreAllMocks()
  await query("truncate jobs cascade")
})

test("a title matches in any word order and spelling, with seniority set aside", () => {
  expect(titleWords("Sr. Front-End Developer II")).toEqual(["frontend", "engineer"])
  expect(matchesTitle("Software Engineer, Frontend", ["Frontend Engineer"])).toBe(true)
  expect(matchesTitle("Backend Engineer", ["Frontend Engineer"])).toBe(false)
  expect(matchesTitle("Anything", ["Senior"])).toBe(false)
})

test("every board's postings come back in one shape, and only matching titles are kept", async () => {
  answerBoards()
  const { postings, failed } = await callTool("search_jobs", {
    titles: ["Frontend Engineer"],
    sources: ["remotive", "himalayas", "jobicy", "remoteok"],
  })
  expect(failed).toEqual([])
  expect(
    postings.map((found) => [found.source, found.externalId, found.title, found.company]),
  ).toEqual([
    ["remotive", "11", "Senior Frontend Engineer", "Quillstack"],
    ["himalayas", "https://himalayas.app/jobs/7", "Front-end Developer", "Lumen Ledger"],
    ["jobicy", "31", "Frontend Engineer & Designer", "Ottervale"],
    ["remoteok", "41", "Frontend Engineer", "Café Labs"],
  ])
  expect(postings[0]).toMatchObject({
    location: "Remote",
    remote: true,
    description: "Build our design system.\n- React",
    postedAt: "2026-11-01T09:00:00.000Z",
  })
  expect(postings[1]).toMatchObject({
    location: "Canada, United States",
    salary: "USD 90,000 to 120,000",
    tags: ["design systems"],
  })
})

test("a board that is down is named, and the others still answer", async () => {
  answerBoards(["https://jobicy.com"])
  const { postings, failed } = await callTool("search_jobs", {
    titles: ["Frontend Engineer"],
    sources: ["remotive", "jobicy"],
  })
  expect(postings.map((found) => found.source)).toEqual(["remotive"])
  expect(failed).toEqual([{ source: "jobicy", reason: "HTTP 503" }])
})

test("a posting is stored once, and seeing it again only moves its last-seen time", async () => {
  answerBoards()
  const { postings } = await callTool("search_jobs", {
    titles: ["Frontend Engineer"],
    sources: ["remotive", "himalayas"],
  })
  expect(await callTool("save_jobs", { postings })).toEqual({ saved: 2, alreadySeen: 0 })
  await query("update jobs set last_seen_at = now() - interval '2 days'")
  expect(await callTool("save_jobs", { postings: [...postings, postings[0]] })).toEqual({
    saved: 0,
    alreadySeen: 2,
  })

  const rows = await query<{ title: string; company: string; fresh: boolean; tags: string[] }>(
    `select title, company, last_seen_at > now() - interval '1 minute' as fresh, posting->'tags' as tags
     from jobs order by title`,
  )
  expect(rows).toEqual([
    {
      title: "Front-end Developer",
      company: "Lumen Ledger",
      fresh: true,
      tags: ["design systems"],
    },
    { title: "Senior Frontend Engineer", company: "Quillstack", fresh: true, tags: ["react"] },
  ])
  expect(
    await query(
      "select title, to_char(posted_at at time zone 'UTC', 'YYYY-MM-DD') as posted from jobs order by title",
    ),
  ).toEqual([
    { title: "Front-end Developer", posted: "2026-10-26" },
    { title: "Senior Frontend Engineer", posted: "2026-11-01" },
  ])
})

test("a job whose posting names no company says so, and is named without a dangling at", async () => {
  const { jobName, whereOf } = await import("@/components/results/job-path")
  expect(whereOf("", "Global")).toBe("Company not named · Global")
  expect(whereOf("Vaero", "")).toBe("Vaero")
  expect(whereOf("Vaero", "India")).toBe("Vaero · India")
  expect(jobName("Software Engineer", "")).toBe('"Software Engineer"')
  expect(jobName("Full Stack Developer", "Vaero")).toBe('"Full Stack Developer" at Vaero')
})
