import { readFileSync } from "node:fs"

import { MockLanguageModelV4 } from "ai/test"
import { beforeEach, expect, test, vi } from "vitest"

import * as provider from "@/lib/ai/provider"
import { query } from "@/lib/db/client"
import { runSkill } from "@/lib/skills"
import * as page from "@/lib/web/page"

vi.mock("@/lib/knowledge/embed", () => ({
  dimensions: 768,
  embed: async (texts: string[]) => texts.map(() => [1, ...new Array<number>(767).fill(0)]),
}))

const header = {
  title: "Platform Engineer",
  company: "Example Co",
  location: "Lisbon",
  remote: false,
  salary: "",
}

function answerWith(value: unknown) {
  const model = new MockLanguageModelV4({
    doGenerate: {
      content: [{ type: "text" as const, text: JSON.stringify(value) }],
      finishReason: { unified: "stop" as const, raw: undefined },
      usage: {
        inputTokens: { total: 100, noCache: 100, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 20, text: 20, reasoning: 0 },
      },
      warnings: [],
    },
  })
  vi.spyOn(provider, "modelFor").mockResolvedValue({ model, id: "claude-haiku-5-5" })
  return model
}

const serve = (html: string) =>
  vi
    .spyOn(page, "fetchHtml")
    .mockResolvedValue({ url: new URL("https://example.com/jobs/1#apply"), html })

const context = { unattended: false }
const pasted = `Platform Engineer at Example Co, Lisbon.\n${"You will run our platform and keep it reliable. ".repeat(8)}`

beforeEach(async () => {
  vi.restoreAllMocks()
  await query("truncate searches, jobs, model_calls cascade")
})

test("a link whose page states the posting as structured data is read without a model", async () => {
  serve(readFileSync("test/fixtures/graph-page.html", "utf8"))
  const model = answerWith(header)

  const result = await runSkill("read_posting", { link: "https://example.com/short" }, context)

  expect(result).toMatchObject({
    kind: "read_posting",
    title: "Platform Engineer",
    company: "Example Co",
    remote: true,
    salary: "USD 75 an hour",
    url: "https://example.com/jobs/1",
    closed: false,
  })
  expect(model.doGenerateCalls).toHaveLength(0)
  const [job] = await query(
    "select source, external_id, title, pinned_at is not null as pinned from jobs",
  )
  expect(job).toEqual({
    source: "pasted",
    external_id: "https://example.com/jobs/1",
    title: "Platform Engineer",
    pinned: true,
  })
  expect(await query("select count(*)::int as searches from searches")).toEqual([{ searches: 0 }])
})

test("a page without structured data has its header read by the model and its text kept whole", async () => {
  serve(`<nav>Careers</nav><h1>Platform Engineer</h1><p>${pasted}</p>`)
  const model = answerWith(header)

  const result = await runSkill("read_posting", { link: "https://example.com/jobs/1" }, context)

  expect(result).toMatchObject({
    title: "Platform Engineer",
    company: "Example Co",
    location: "Lisbon",
  })
  expect(model.doGenerateCalls).toHaveLength(1)
  const [{ description }] = await query<{ description: string }>(
    "select posting->>'description' as description from jobs",
  )
  expect(description).toContain("keep it reliable")
  expect(description).not.toContain("Careers")
})

test("pasted text is stored once however often it is pasted, and read once", async () => {
  answerWith(header)
  const first = await runSkill("read_posting", { text: pasted }, context)
  const again = answerWith(header)
  const second = await runSkill("read_posting", { text: `  ${pasted}\n` }, context)

  expect(first).toMatchObject({ url: "" })
  expect(second.kind === "read_posting" && first.kind === "read_posting" && second.jobId).toBe(
    first.kind === "read_posting" && first.jobId,
  )
  const [{ jobs, matches }] = await query<{ jobs: string; matches: string }>(
    "select (select count(*) from jobs) as jobs, (select count(*) from matches) as matches",
  )
  expect([jobs, matches]).toEqual(["1", "0"])
  expect(again.doGenerateCalls).toHaveLength(0)
  expect(second).toMatchObject({ found: { by: [] } })
})

test("pasted text that is nearly a stored posting is shown as that posting, found earlier", async () => {
  answerWith(header)
  const first = await runSkill("read_posting", { text: pasted }, context)
  answerWith(header)
  const second = await runSkill(
    "read_posting",
    { text: `${pasted}\nApply by Friday with your resume.` },
    context,
  )

  expect(second).toMatchObject({
    kind: "read_posting",
    jobId: first.kind === "read_posting" ? first.jobId : "",
    found: { by: [] },
  })
  const [{ jobs, groups }] = await query<{ jobs: string; groups: string }>(
    "select count(*) as jobs, count(distinct group_key) as groups from jobs",
  )
  expect([jobs, groups]).toEqual(["2", "1"])
})

test("what cannot be a posting is refused with what to do", async () => {
  await expect(runSkill("read_posting", {}, context)).rejects.toThrow()
  await expect(
    runSkill("read_posting", { link: "https://example.com", text: pasted }, context),
  ).rejects.toThrow()

  serve("<div id='root'></div><script>render()</script>")
  await expect(
    runSkill("read_posting", { link: "https://example.com/jobs/1" }, context),
  ).rejects.toThrow("Paste the posting's text instead.")

  answerWith({ ...header, title: "" })
  await expect(runSkill("read_posting", { text: pasted }, context)).rejects.toThrow(
    "No job title could be read",
  )
})

test("a page that says its posting is closed stores the job closed, and a pasted closed job stays added", async () => {
  serve(
    readFileSync("test/fixtures/graph-page.html", "utf8").replace(
      '"title":"Platform Engineer",',
      '"title":"Platform Engineer","validThrough":"2020-01-01",',
    ),
  )
  answerWith(header)

  const result = await runSkill("read_posting", { link: "https://example.com/short" }, context)

  expect(result).toMatchObject({ kind: "read_posting", closed: true })
  expect(
    await query(
      "select closed_at is not null as closed, pinned_at is not null as pinned from jobs",
    ),
  ).toEqual([{ closed: true, pinned: true }])
})
