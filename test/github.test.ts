import { MockLanguageModelV4 } from "ai/test"
import { beforeEach, expect, test, vi } from "vitest"

import * as provider from "@/lib/ai/provider"
import { query } from "@/lib/db/client"
import { checkGithubSignIn, githubAccess, githubApp, startGithubSignIn } from "@/lib/github/app"
import { readRepo } from "@/lib/github/read"
import { GitHubError, githubLogin, githubTokenIn, keepGithubToken } from "@/lib/github/token"
import { hideKeys } from "@/lib/ai/connect"
import { ingest } from "@/lib/knowledge/ingest"
import { getSetting, setSetting } from "@/lib/settings"
import { runSkill } from "@/lib/skills"
import { callTool } from "@/lib/tools"

vi.mock("@/lib/knowledge/embed", () => ({
  dimensions: 768,
  embed: async (texts: string[]) => texts.map(() => [1, ...new Array<number>(767).fill(0)]),
}))

const listed = [
  {
    full_name: "jordanrivera/quill-ui",
    description: "A React component library",
    language: "TypeScript",
    topics: ["react", "design-system"],
    stargazers_count: 120,
    html_url: "https://github.com/jordanrivera/quill-ui",
    fork: false,
    archived: false,
  },
  {
    full_name: "jordanrivera/react",
    html_url: "x",
    stargazers_count: 0,
    fork: true,
    archived: false,
  },
  {
    full_name: "jordanrivera/old",
    html_url: "x",
    stargazers_count: 0,
    fork: false,
    archived: true,
  },
  {
    full_name: "jordanrivera/dotfiles",
    description: null,
    language: null,
    stargazers_count: 0,
    html_url: "https://github.com/jordanrivera/dotfiles",
    fork: false,
    archived: false,
  },
]

function answerGitHub(status = 200) {
  const asked: string[] = []
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = String(input)
    asked.push(url.replace("https://api.github.com", ""))
    if (status !== 200) return new Response("{}", { status })
    if (url.includes("/users/jordanrivera/repos")) return Response.json(listed)
    if (url.endsWith("/repos/jordanrivera/quill-ui/readme"))
      return new Response("# quill-ui\nAccessible React components, tested with Playwright.")
    return new Response("Not Found", { status: 404 })
  })
  return asked
}

const ledger = {
  full_name: "acme/ledger",
  description: "Double-entry bookkeeping for small teams",
  language: "Go",
  topics: ["accounting"],
  stargazers_count: 0,
  html_url: "https://github.com/acme/ledger",
  fork: true,
  archived: true,
  private: true,
}

function answerRepository() {
  const asked: { path: string; token: string | null }[] = []
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input)
    const token = new Headers(init?.headers).get("Authorization")
    asked.push({ path: url.replace("https://api.github.com", ""), token })
    if (url.endsWith("/repos/acme/ledger"))
      return token ? Response.json(ledger) : new Response("{}", { status: 404 })
    if (url.endsWith("/repos/acme/ledger/readme"))
      return new Response("# ledger\nPostings are balanced before they are stored.")
    return new Response("Not Found", { status: 404 })
  })
  return asked
}

function answerModel(value: unknown) {
  const model = new MockLanguageModelV4({
    doGenerate: {
      content: [{ type: "text" as const, text: JSON.stringify(value) }],
      finishReason: { unified: "stop" as const, raw: undefined },
      usage: {
        inputTokens: { total: 100, noCache: 100, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 50, text: 50, reasoning: 0 },
      },
      warnings: [],
    },
  })
  vi.spyOn(provider, "modelFor").mockResolvedValue({ model, id: "claude-sonnet-5-5" })
  return model
}

const facts = {
  repos: [
    {
      fullName: "jordanrivera/quill-ui",
      facts: ["Built quill-ui, a React component library written in TypeScript."],
    },
  ],
}
const context = { unattended: false }

beforeEach(async () => {
  vi.restoreAllMocks()
  await query("truncate documents, entries, model_calls cascade")
})

test("a user's own active repositories are read with their READMEs, leaving out forks and archives", async () => {
  const asked = answerGitHub()
  const { repos } = await callTool("read_github", { username: "@jordanrivera" })
  expect(repos.map((repo) => repo.fullName)).toEqual([
    "jordanrivera/quill-ui",
    "jordanrivera/dotfiles",
  ])
  expect(repos[0]).toMatchObject({
    language: "TypeScript",
    topics: ["react", "design-system"],
    stars: 120,
    readme: "# quill-ui\nAccessible React components, tested with Playwright.",
  })
  expect(repos[1]).toMatchObject({ description: "", language: "", readme: "" })
  expect(asked.filter((path) => path.includes("/readme"))).toHaveLength(2)
})

test("what GitHub refuses is explained", async () => {
  answerGitHub(404)
  await expect(callTool("read_github", { username: "nobody-here" })).rejects.toThrow(
    'There is no GitHub user called "nobody-here".',
  )
  answerGitHub(403)
  await expect(callTool("read_github", { username: "jordanrivera" })).rejects.toThrow(
    "Try again in an hour.",
  )
  const never = vi.spyOn(globalThis, "fetch")
  never.mockClear()
  await expect(callTool("read_github", { username: "../etc/passwd" })).rejects.toThrow(GitHubError)
  expect(never).not.toHaveBeenCalled()
})

test("importing GitHub saves each repository's facts in the github collection, once", async () => {
  answerGitHub()
  const model = answerModel(facts)

  const result = await runSkill("import_github", { username: "jordanrivera" }, context)

  expect(result).toEqual({
    kind: "import_github",
    username: "jordanrivera",
    repos: [
      {
        fullName: "jordanrivera/quill-ui",
        url: "https://github.com/jordanrivera/quill-ui",
        facts: facts.repos[0].facts,
        added: 1,
        duplicate: false,
        leftOut: [],
      },
    ],
    failed: [],
    links: ["github.com/jordanrivera"],
  })
  const prompts = model.doGenerateCalls.map((call) => JSON.stringify(call.prompt))
  for (const prompt of prompts) expect(prompt.match(/Repository: /g)!.length).toBeLessThanOrEqual(4)
  const sent = prompts.find((prompt) => prompt.includes("Repository: jordanrivera/quill-ui"))
  expect(sent).toContain("Repository: jordanrivera/quill-ui")
  expect(sent).toContain("Stars: 120")
  expect(sent).toContain("tested with Playwright")
  const rows = await query(
    "select c.collection, d.name, d.origin from chunks c join documents d on d.id = c.document_id",
  )
  expect(rows).toEqual([{ collection: "github", name: "jordanrivera/quill-ui", origin: "github" }])

  const unasked = answerModel(facts)
  const again = await runSkill("import_github", { username: "jordanrivera" }, context)
  expect(again).toMatchObject({
    kind: "import_github",
    username: "jordanrivera",
    repos: [],
    failed: [],
  })
  expect(unasked.doGenerateCalls).toHaveLength(0)
})

test("a fact about a repository that names what it does not show is left out", async () => {
  answerGitHub()
  const invented = "Built quill-ui on Kubernetes, serving 2 million users."
  answerModel({
    repos: [{ fullName: "jordanrivera/quill-ui", facts: [...facts.repos[0].facts, invented] }],
  })

  const result = await runSkill("import_github", { username: "jordanrivera" }, context)

  expect(result.kind === "import_github" && result.repos[0]).toMatchObject({
    facts: facts.repos[0].facts,
    added: 1,
    leftOut: [{ text: invented, missing: ["Kubernetes", "2"] }],
  })
})

const token = "ghp_abcdefghijklmnopqrstuvwxyz0123456789"

test("one repository is read by its name, fork, archived and private alike, once GitHub is connected", async () => {
  await query("truncate settings")
  const asked = answerRepository()
  await expect(readRepo("acme", "ledger")).rejects.toThrow(
    "GitHub has no repository github.com/acme/ledger that Provenfit may read. If it is private, connect GitHub first.",
  )
  await setSetting("githubToken", token)
  expect(await readRepo("acme", "ledger")).toEqual({
    fullName: "acme/ledger",
    description: "Double-entry bookkeeping for small teams",
    language: "Go",
    topics: ["accounting"],
    stars: 0,
    url: "https://github.com/acme/ledger",
    readme: "# ledger\nPostings are balanced before they are stored.",
    private: true,
  })
  expect(asked.map(({ path }) => path)).toEqual([
    "/repos/acme/ledger",
    "/repos/acme/ledger",
    "/repos/acme/ledger/readme",
  ])
  expect(asked.at(-1)?.token).toBe(`Bearer ${token}`)
  const never = vi.spyOn(globalThis, "fetch")
  never.mockClear()
  await expect(readRepo("acme", "../etc")).rejects.toThrow(GitHubError)
  expect(never).not.toHaveBeenCalled()
})

test("importing one repository saves its facts once, joins the resume's project, and offers its address", async () => {
  await query("truncate settings")
  await setSetting("githubToken", token)
  answerRepository()
  const written = ["Built ledger, double-entry bookkeeping for small teams, in Go."]
  answerModel({ repos: [{ fullName: "acme/ledger", facts: written }] })
  await ingest({
    collection: "resume",
    origin: "upload",
    name: "resume.pdf",
    content: "resume",
    facts: [],
    entries: [
      {
        kind: "project",
        title: "Ledger",
        organisation: "Go",
        place: "",
        starts: "",
        ends: "",
        link: "github.com/acme/ledger",
        facts: ["Contributed to Ledger"],
      },
    ],
  })

  const result = await runSkill(
    "import_github",
    { repository: "https://github.com/acme/ledger/tree/main" },
    context,
  )

  expect(result).toMatchObject({
    kind: "import_github",
    repository: "acme/ledger",
    repos: [{ fullName: "acme/ledger", facts: written, added: 1, duplicate: false }],
    failed: [],
    links: ["github.com/acme/ledger"],
  })
  expect(result).not.toHaveProperty("username")
  const joined = await query<{ title: string; facts: string[] }>(
    `select e.title, array_agg(c.text order by c.created_at) as facts
     from entries e join chunks c on c.entry_id = e.id group by e.id`,
  )
  expect(joined).toEqual([{ title: "Ledger", facts: ["Contributed to Ledger", ...written] }])

  const unasked = answerModel({ repos: [] })
  expect(await runSkill("import_github", { repository: "acme/ledger" }, context)).toMatchObject({
    repos: [],
  })
  expect(unasked.doGenerateCalls).toHaveLength(0)

  await expect(runSkill("import_github", { repository: "orgs/acme" }, context)).rejects.toThrow(
    "github.com/orgs/acme is an organisation",
  )
  await expect(
    runSkill("import_github", { username: "jordanrivera", repository: "acme/ledger" }, context),
  ).rejects.toThrow()
})

test("a GitHub token is found in what the user writes and shortened where it is stored", () => {
  expect(githubTokenIn(`here is my token ${token} thanks`)).toBe(token)
  expect(githubTokenIn("github_pat_11ABCDEFG0abcdefghijklmnopqrstuvwxyz_0123456789")).toMatch(
    /^github_pat_/,
  )
  expect(githubTokenIn("my username is s0vers")).toBeUndefined()
  expect(hideKeys(`here is my token ${token}`)).toBe("here is my token ghp_abc…6789")
  expect(hideKeys(`git clone https://${token}@github.com/me/app.git`)).toBe(
    "git clone https://ghp_abc…6789@github.com/me/app.git",
  )
  const other = `ghp_${"z".repeat(36)}`
  const key = `sk-ant-api03-${"k".repeat(40)}`
  expect(hideKeys(`not ${token} but ${other}, and ${key}`)).toBe(
    "not ghp_abc…6789 but ghp_zzz…zzzz, and sk-ant-…kkkk",
  )
})

test("with a token, the user's own private repositories are read; anyone else's stay public", async () => {
  await query("truncate settings")
  const asked: { path: string; authorised: boolean }[] = []
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input)
    const headers = new Headers(init?.headers)
    asked.push({
      path: url.replace("https://api.github.com", ""),
      authorised: headers.get("Authorization") === `Bearer ${token}`,
    })
    if (url.endsWith("/user")) return Response.json({ login: "JordanRivera" })
    if (url.includes("/user/repos"))
      return Response.json([
        { ...listed[0], full_name: "jordanrivera/secret-api", private: true },
        listed[0],
      ])
    if (url.includes("/users/someoneelse/repos")) return Response.json([listed[3]])
    return new Response("Not Found", { status: 404 })
  })

  expect(await githubLogin(token)).toBe("JordanRivera")
  await setSetting("githubToken", token)
  await setSetting("githubLogin", "JordanRivera")

  const { repos } = await callTool("read_github", { username: "jordanrivera" })
  expect(repos.map((repo) => [repo.fullName, repo.private])).toEqual([
    ["jordanrivera/secret-api", true],
    ["jordanrivera/quill-ui", false],
  ])
  expect(asked.find((one) => one.path.startsWith("/user/repos"))).toMatchObject({
    path: expect.stringContaining("visibility=all"),
    authorised: true,
  })

  await callTool("read_github", { username: "someoneelse" })
  expect(asked.some((one) => one.path.startsWith("/users/someoneelse/repos"))).toBe(true)
})

test("a token on its way into the conversation is saved when GitHub accepts it and shortened either way", async () => {
  await query("truncate settings")
  let accepts = false
  const asked = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () =>
      accepts ? Response.json({ login: "JordanRivera" }) : new Response("Bad", { status: 401 }),
    )

  const refused = await keepGithubToken(`use ${token} please`)
  expect(refused).toEqual({ words: "use ghp_abc…6789 please", token: "refused" })
  expect(await getSetting("githubToken")).toBeNull()

  accepts = true
  const saved = await keepGithubToken(`use ${token} please`)
  expect(saved).toEqual({ words: "use ghp_abc…6789 please", token: "saved" })
  expect(await getSetting("githubToken")).toBe(token)
  expect(await getSetting("githubLogin")).toBe("JordanRivera")

  asked.mockClear()
  expect(await keepGithubToken("my username is jordanrivera")).toEqual({
    words: "my username is jordanrivera",
    token: "none",
  })
  expect(asked).not.toHaveBeenCalled()
})

test("signing in by code saves access when the user has entered it, and renews it before it runs out", async () => {
  await query("truncate settings")
  const shipped = githubApp.clientId
  githubApp.clientId = ""
  await expect(startGithubSignIn()).rejects.toThrow("personal access token")

  githubApp.clientId = "Iv23testclient"
  const answers: Record<string, unknown>[] = [
    { error: "authorization_pending" },
    { error: "slow_down", interval: 10 },
    {
      access_token: "ghu_first",
      expires_in: 28_800,
      refresh_token: "ghr_first",
      refresh_token_expires_in: 15_897_600,
    },
  ]
  const asked: { url: string; body: string }[] = []
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input)
    asked.push({ url, body: String(init?.body ?? "") })
    if (url.endsWith("/login/device/code"))
      return Response.json({
        device_code: "device-1",
        user_code: "WDJB-MJHT",
        verification_uri: "https://github.com/login/device",
        expires_in: 900,
        interval: 5,
      })
    if (url.endsWith("/login/oauth/access_token")) {
      if (String(init?.body).includes("grant_type=refresh_token"))
        return Response.json({
          access_token: "ghu_second",
          expires_in: 28_800,
          refresh_token: "ghr_second",
        })
      return Response.json(answers.shift())
    }
    if (url.endsWith("/user")) return Response.json({ login: "JordanRivera" })
    if (url.includes("/user/installations")) return Response.json({ total_count: 1 })
    return new Response("Not Found", { status: 404 })
  })

  const began = 1_800_000_000_000
  const shown = await startGithubSignIn(began)
  expect(shown).toEqual({
    userCode: "WDJB-MJHT",
    verificationUri: "https://github.com/login/device",
    expiresAt: new Date(began + 900_000).toISOString(),
  })
  expect(asked[0].body).toBe("client_id=Iv23testclient")

  expect(await checkGithubSignIn("WDJB-MJHT", began + 6000)).toEqual({
    state: "waiting",
    interval: 5,
  })
  const before = asked.length
  expect(await checkGithubSignIn("WDJB-MJHT", began + 8000)).toEqual({
    state: "waiting",
    interval: 5,
  })
  expect(asked).toHaveLength(before)
  expect(await checkGithubSignIn("WDJB-MJHT", began + 12_000)).toEqual({
    state: "waiting",
    interval: 10,
  })
  expect(await checkGithubSignIn("WDJB-MJHT", began + 23_000)).toEqual({
    state: "connected",
    login: "JordanRivera",
    chosen: true,
  })
  expect(await getSetting("githubToken")).toBe("ghu_first")
  expect(await getSetting("githubLogin")).toBe("JordanRivera")
  expect(await checkGithubSignIn("WDJB-MJHT", began + 40_000)).toEqual({
    state: "over",
    login: "JordanRivera",
  })

  expect(await githubAccess(began + 3_600_000)).toBe("ghu_first")
  expect(await githubAccess(began + 28_700_000)).toBe("ghu_second")
  expect(await getSetting("githubRefreshToken")).toBe("ghr_second")
  expect(asked.at(-1)?.body).toContain("refresh_token=ghr_first")
  expect(asked.at(-1)?.body).not.toContain("client_secret")
  githubApp.clientId = shipped
})

test("a repository is a project entry, and joins the resume's project that links to it", async () => {
  await query("truncate settings")
  answerGitHub()
  answerModel(facts)
  await runSkill("import_github", { username: "jordanrivera" }, context)
  const made = await query<{ kind: string; title: string; link: string; facts: string[] }>(
    `select e.kind, e.title, e.link, array_agg(c.text) as facts
     from entries e join chunks c on c.entry_id = e.id group by e.id`,
  )
  expect(made).toEqual([
    {
      kind: "project",
      title: "quill-ui",
      link: "https://github.com/jordanrivera/quill-ui",
      facts: facts.repos[0].facts,
    },
  ])

  await query("truncate documents, entries cascade")
  const { factIds } = await ingest({
    collection: "resume",
    origin: "upload",
    name: "resume.pdf",
    content: "resume",
    facts: [],
    entries: [
      {
        kind: "project",
        title: "Quill UI",
        organisation: "React, TypeScript",
        place: "",
        starts: "",
        ends: "Open Source",
        link: "https://github.com/JordanRivera/Quill-UI/",
        facts: ["Built Quill UI"],
      },
    ],
  })
  await runSkill("import_github", { username: "jordanrivera" }, context)
  const joined = await query<{ title: string; facts: string[] }>(
    `select e.title, array_agg(c.text order by c.created_at) as facts
     from entries e join chunks c on c.entry_id = e.id group by e.id`,
  )
  expect(joined).toEqual([
    { title: "Quill UI", facts: ["Built Quill UI", ...facts.repos[0].facts] },
  ])
  expect(factIds).toHaveLength(1)
})

test("a resume read after its repository takes the repository's facts into its own project", async () => {
  await query("truncate settings")
  answerGitHub()
  answerModel(facts)
  await runSkill("import_github", { username: "jordanrivera" }, context)
  const text = "Quill UI | React, TypeScript\n- Built Quill UI"
  answerModel({
    collection: "resume",
    facts: [],
    entries: [
      {
        kind: "project",
        title: "Quill UI",
        organisation: "React, TypeScript",
        place: "",
        starts: "",
        ends: "",
        link: "https://github.com/JordanRivera/quill-ui",
        facts: ["Built Quill UI"],
      },
    ],
    contact: { name: "", address: "", title: "" },
  })
  await runSkill(
    "import_document",
    {
      name: "resume.pdf",
      text,
      links: ["https://github.com/JordanRivera/quill-ui"],
      origin: "upload",
    },
    context,
  )
  const projects = await query<{ title: string; facts: string[] }>(
    `select e.title, array_agg(c.text order by c.created_at) as facts
     from entries e join chunks c on c.entry_id = e.id group by e.id`,
  )
  expect(projects).toEqual([
    { title: "Quill UI", facts: [...facts.repos[0].facts, "Built Quill UI"] },
  ])
  const [{ count }] = await query<{ count: string }>("select count(*) from entries")
  expect(count).toBe("1")
})

async function expiringAccess(now: number) {
  await query("truncate settings")
  await setSetting("githubToken", "ghu_old")
  await setSetting("githubLogin", "JordanRivera")
  await setSetting("githubRefreshToken", "ghr_old")
  await setSetting("githubTokenExpiresAt", new Date(now + 60_000).toISOString())
}

test("two reads that need renewed access together renew it once and both use the new token", async () => {
  const now = 1_800_000_000_000
  await expiringAccess(now)
  const spent = new Set<string>()
  const renewals: string[] = []
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
    const refresh = new URLSearchParams(String(init?.body)).get("refresh_token") ?? ""
    renewals.push(refresh)
    await new Promise((resolve) => setTimeout(resolve, 50))
    if (spent.has(refresh)) return Response.json({ error: "bad_refresh_token" })
    spent.add(refresh)
    return Response.json({ access_token: "ghu_new", expires_in: 28_800, refresh_token: "ghr_new" })
  })

  const tokens = await Promise.all([githubAccess(now), githubAccess(now)])

  expect(tokens).toEqual(["ghu_new", "ghu_new"])
  expect(renewals).toEqual(["ghr_old"])
  expect(await getSetting("githubToken")).toBe("ghu_new")
  expect(await getSetting("githubRefreshToken")).toBe("ghr_new")
  expect(await getSetting("githubLogin")).toBe("JordanRivera")
})

test("access GitHub refuses to renew forgets the connection", async () => {
  const now = 1_800_000_000_000
  await expiringAccess(now)
  vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
    Response.json({ error: "bad_refresh_token" }),
  )

  await expect(githubAccess(now)).rejects.toThrow("Connect GitHub again")
  expect(await getSetting("githubToken")).toBeNull()
  expect(await getSetting("githubLogin")).toBeNull()
})
