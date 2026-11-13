import { beforeEach, expect, test, vi } from "vitest"

import { query } from "@/lib/db/client"
import { boardFromLink, boardInPage } from "@/lib/jobs/boards/find"
import { parseBoardList } from "@/lib/jobs/boards/list"
import { refreshBoards, saveBoard } from "@/lib/jobs/boards/refresh"
import { samePage } from "@/lib/jobs/boards/site"
import * as http from "@/lib/jobs/http"
import { callTool } from "@/lib/tools"
import * as page from "@/lib/web/page"
import * as read from "@/lib/web/read"
import * as robots from "@/lib/web/robots"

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

/** A company's website: what each of its addresses serves, and its robots.txt. Any other address is missing. */
function website(pages: Record<string, string>, rules = "") {
  vi.spyOn(robots, "siteRules").mockResolvedValue(robots.parseRobots(rules))
  return vi.spyOn(read, "readPage").mockImplementation(async (link) => {
    if (pages[link] === undefined) {
      const missing = new page.PageError("The page answered 404.")
      missing.status = 404
      throw missing
    }
    return { url: new URL(link), html: pages[link], rendered: false }
  })
}

const declared = (title: string, extra: object = {}) =>
  `<script type="application/ld+json">${JSON.stringify({
    "@type": "JobPosting",
    title,
    hiringOrganization: { name: "Acme Robotics" },
    jobLocationType: "TELECOMMUTE",
    datePosted: "2026-11-01",
    description: `<p>${title} at Acme.</p>`,
    ...extra,
  })}</script>`

beforeEach(async () => {
  vi.restoreAllMocks()
  await query("truncate boards, jobs cascade")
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
  website({ "https://example.com/careers": "<p>We are not hiring.</p>" })
  await expect(callTool("connect_board", { link: "https://example.com/careers" })).rejects.toThrow(
    "No job board or job postings were found",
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

test("a site's robots.txt is read for the rules that apply to Provenfit", () => {
  const rules = robots.parseRobots(
    [
      "User-agent: googlebot",
      "Disallow: /",
      "",
      "User-agent: *",
      "Disallow: /careers/internal/ # staff only",
      "Disallow: /*.pdf$",
      "Allow: /careers/internal/open",
      "Disallow:",
      "Sitemap: https://acme.test/pages.xml",
    ].join("\n"),
  )
  const allowed = (path: string) => robots.allows(rules, new URL(path, "https://acme.test"))
  expect(allowed("/careers/frontend")).toBe(true)
  expect(allowed("/careers/internal/payroll")).toBe(false)
  // The longer rule decides.
  expect(allowed("/careers/internal/open-day")).toBe(true)
  expect(allowed("/files/handbook.pdf")).toBe(false)
  expect(allowed("/files/handbook.pdf?download=1")).toBe(true)
  expect(rules.sitemaps).toEqual(["https://acme.test/pages.xml"])
  // A group that names Provenfit is used instead of the one for everyone.
  const own = robots.parseRobots(
    "User-agent: *\nDisallow: /\n\nUser-agent: Provenfit\nDisallow: /private",
  )
  expect(robots.allows(own, new URL("https://acme.test/careers"))).toBe(true)
  expect(robots.allows(robots.parseRobots(""), new URL("https://acme.test/anything"))).toBe(true)
})

test("a hosted board is found wherever a careers page writes its address", () => {
  expect(
    boardInPage(
      '<script src="https://boards.greenhouse.io/embed/job_board/js?for=quillstack&amp;b=1"></script>',
    ),
  ).toEqual({ system: "greenhouse", slug: "quillstack" })
  expect(
    boardInPage('<script>window.jobs = {"url":"https:\\/\\/jobs.lever.co\\/lumen\\/9a"}</script>'),
  ).toEqual({ system: "lever", slug: "lumen" })
  expect(boardInPage('<a href="https://example.com/jobs">Jobs</a>')).toBeNull()
  expect(samePage(new URL("https://acme.test/careers/designer/?utm_source=x&team=2#apply"))).toBe(
    "https://acme.test/careers/designer?team=2",
  )
})

test("a company's own address leads to the hosted board its careers page uses", async () => {
  answerBoards()
  const read = website({
    "https://quillstack.test": `<nav><a href="/about">About</a><a href="/company/careers">Careers</a>
      <a href="https://elsewhere.test/jobs">Jobs at our partner</a></nav>`,
    "https://quillstack.test/company/careers":
      '<h1>Work with us</h1><iframe src="https://boards.greenhouse.io/embed/job_board?for=quillstack"></iframe>',
  })

  expect(await callTool("connect_board", { link: "quillstack.test" })).toEqual({
    system: "greenhouse",
    slug: "quillstack",
    name: "quillstack",
    postings: 2,
  })
  // Only the address given and its careers page were read; another company's jobs page was not.
  expect(read.mock.calls.map(([link]) => link)).toEqual([
    "https://quillstack.test",
    "https://quillstack.test/company/careers",
  ])
})

test("a company with its own careers page becomes a board of the jobs its pages declare", async () => {
  const read = website(
    {
      "https://acme.test": '<footer><a href="/careers">Careers</a></footer>',
      "https://acme.test/careers": `<h1>Open roles</h1>
        <a href="/careers/frontend-engineer?utm_source=home">Frontend Engineer</a>
        <a href="/careers/frontend-engineer/">Apply</a>
        <a href="/careers/designer">Designer</a>
        <a href="/careers/internal/payroll">Payroll</a>
        <a href="/careers/culture">Our culture</a>
        <a href="/blog">Blog</a>`,
      "https://acme.test/careers/frontend-engineer": declared("Frontend Engineer"),
      "https://acme.test/careers/designer": declared("Designer", { validThrough: "2020-01-01" }),
      "https://acme.test/careers/internal/payroll": declared("Payroll Lead"),
      "https://acme.test/careers/culture": "<p>We like robots.</p>",
    },
    "User-agent: *\nDisallow: /careers/internal/",
  )

  expect(await callTool("connect_board", { link: "https://acme.test" })).toEqual({
    system: "site",
    slug: "https://acme.test/careers",
    name: "Acme Robotics",
    postings: 1,
  })
  const asked = read.mock.calls.map(([link]) => link)
  // The same job linked twice is read once, and a page the site asks not to be read is left alone.
  expect(asked.filter((link) => link.includes("frontend-engineer"))).toHaveLength(1)
  expect(asked).not.toContain("https://acme.test/careers/internal/payroll")

  const { postings } = await callTool("search_jobs", {
    titles: ["Frontend Engineer"],
    sources: ["companies"],
  })
  expect(postings).toMatchObject([
    {
      externalId: "site:https://acme.test/careers:https://acme.test/careers/frontend-engineer",
      title: "Frontend Engineer",
      company: "Acme Robotics",
      location: "Remote",
      remote: true,
      url: "https://acme.test/careers/frontend-engineer",
      description: "Frontend Engineer at Acme.",
    },
  ])
  // The description came with the listing, so the search read no page.
  expect(read.mock.calls).toHaveLength(asked.length)

  // The next day's refresh reads the careers page again and drops a job that is no longer linked.
  await query("update boards set checked_at = now() - interval '2 days'")
  website({ "https://acme.test/careers": "<h1>Open roles</h1><p>None right now.</p>" })
  await refreshBoards({ limit: 1 })
  expect(await query("select job_count from boards where system = 'site'")).toEqual([
    { job_count: 0 },
  ])
})

test("a careers page the home page does not link to is found in the sitemap", async () => {
  const read = website({
    "https://acme.test": "<h1>Acme Robotics</h1>",
    "https://acme.test/team/open-positions": `${declared("Frontend Engineer", { url: "/team/open-positions/1" })}
      ${declared("Designer", { url: "/team/open-positions/2" })}`,
  })
  vi.spyOn(page, "fetchHtml").mockResolvedValue({
    url: new URL("https://acme.test/sitemap.xml"),
    html: `<urlset><url><loc>https://acme.test/pricing</loc></url>
      <url><loc>https://acme.test/team/open-positions</loc></url></urlset>`,
  })

  // A page that declares several jobs is the list itself, so no further page is read.
  expect(await callTool("connect_board", { link: "https://acme.test" })).toMatchObject({
    system: "site",
    slug: "https://acme.test/team/open-positions",
    postings: 2,
  })
  expect(read.mock.calls).toHaveLength(2)
})

test("a hosted board closes the jobs it stops listing and reopens them when it lists them again", async () => {
  answerBoards()
  const board = { system: "greenhouse" as const, slug: "clos_ng", name: "Closing Co" }
  await query("insert into boards (system, slug, name, connected) values ($1, $2, $3, true)", [
    board.system,
    board.slug,
    board.name,
  ])
  // An underscore in the slug is a character, not a wildcard, so another board's job is left alone.
  for (const externalId of ["greenhouse:clos_ng:1", "greenhouse:clos_ng:2", "greenhouse:closXng:1"])
    await query(
      `insert into jobs (source, external_id, url, title, company, posting, embedding)
       values ('companies', $1, 'https://x', 'Engineer', 'Closing Co', '{}', array_fill(0.1::float8, array[768])::vector)`,
      [externalId],
    )
  const listing = (jobId: string) => ({
    jobId,
    title: "Engineer",
    location: "",
    remote: true,
    url: "https://x",
    postedAt: published,
  })
  const closed = async () =>
    (
      await query<{ external_id: string }>(
        "select external_id from jobs where closed_at is not null order by external_id",
      )
    ).map((row) => row.external_id)

  await saveBoard(board, [listing("1")])
  expect(await closed()).toEqual(["greenhouse:clos_ng:2"])

  // A read that lists nothing cannot be told from a broken board, and a read that fails says nothing.
  await saveBoard(board, [])
  await query("update boards set checked_at = null where slug = 'clos_ng'")
  expect(await refreshBoards({ limit: 1 })).toMatchObject({ failed: 1 })
  expect(await closed()).toEqual(["greenhouse:clos_ng:2"])

  // Dropped while the board was failing, a job still closes on the next good read.
  await saveBoard(board, [listing("2")])
  expect(await closed()).toEqual(["greenhouse:clos_ng:1"])
})

test("a careers page closes nothing by leaving a job out, since it reads only some pages a day", async () => {
  const board = { system: "site" as const, slug: "https://acme.example/careers", name: "Acme" }
  await query("insert into boards (system, slug, name) values ($1, $2, $3)", [
    board.system,
    board.slug,
    board.name,
  ])
  await query(
    `insert into jobs (source, external_id, url, title, company, posting, embedding)
     values ('companies', 'site:https://acme.example/careers:https://acme.example/jobs/1', 'https://x',
             'Engineer', 'Acme', '{}', array_fill(0.1::float8, array[768])::vector)`,
  )

  await saveBoard(board, [
    {
      jobId: "https://acme.example/jobs/2",
      title: "Designer",
      location: "",
      remote: true,
      url: "https://acme.example/jobs/2",
      postedAt: published,
    },
  ])

  expect(
    await query("select count(*)::int as closed from jobs where closed_at is not null"),
  ).toEqual([{ closed: 0 }])
})
