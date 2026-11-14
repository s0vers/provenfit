import { expect, test, vi } from "vitest"

import { addLink, saveContact } from "@/app/actions"
import { linkForm } from "@/app/forms"
import { query } from "@/lib/db/client"
import { dailySearchNeedsBudget, saveSearch, setSearchDaily } from "@/lib/jobs/searches"
import {
  changeLinks,
  clearSetting,
  getSetting,
  setSetting,
  settingsForBrowser,
} from "@/lib/settings"
import { linkKind } from "@/lib/settings/links"

// Server actions run outside a request here, where Next has no cache to revalidate.
vi.mock("next/cache", () => ({ revalidatePath: () => {} }))

test("a setting reads back as it was saved, and a second save replaces it", async () => {
  expect(await getSetting("dailyBudgetUsd")).toBeNull()
  await setSetting("dailyBudgetUsd", 2)
  await setSetting("dailyBudgetUsd", 3.5)
  expect(await getSetting("dailyBudgetUsd")).toBe(3.5)
})

test("an invalid value is refused and nothing is stored", async () => {
  await expect(setSetting("timeZone", "Mars/Olympus")).rejects.toThrow()
  await expect(setSetting("provider", "nobody" as never)).rejects.toThrow()
  expect(await getSetting("timeZone")).toBeNull()
})

test("the browser learns that a key is set but never its value", async () => {
  await setSetting("provider", "anthropic")
  await setSetting("apiKey", "sk-test-not-a-real-key")
  const forBrowser = await settingsForBrowser()
  expect(forBrowser.provider).toBe("anthropic")
  expect(forBrowser.apiKey).toEqual({ set: true })
  expect(JSON.stringify(forBrowser)).not.toContain("sk-test")

  await clearSetting("apiKey")
  expect((await settingsForBrowser()).apiKey).toEqual({ set: false })
  expect(await getSetting("apiKey")).toBeNull()
})

test("a link is kept once however it is written, and changed or removed by any spelling", async () => {
  await query("delete from settings where key = 'contact'")
  expect(await changeLinks([{ url: "you.dev" }])).toMatchObject({ added: ["you.dev"] })
  expect(await changeLinks([{ url: "https://www.you.dev/" }])).toMatchObject({ added: [] })
  await changeLinks([{ url: "HTTPS://YOU.DEV", onResume: false }])
  expect((await getSetting("contact"))?.links).toEqual([
    { url: "you.dev", kind: "site", onResume: false },
  ])

  await changeLinks([{ url: "www.you.dev", remove: true }])
  expect((await getSetting("contact"))?.links).toEqual([])
})

test("only a github.com/<user> address is read as GitHub, and a new link must look like one", async () => {
  await query("delete from settings where key = 'contact'")
  const done = await changeLinks([
    { url: "github.com/jordanr/quill-ui", kind: "github" },
    { url: "nonsense" },
    { url: "github.com/jordanr/quill-ui" },
    { url: "github.com/jordanr/quill-ui", kind: "github" },
  ])
  expect(done).toMatchObject({ added: ["github.com/jordanr/quill-ui"], changed: [] })
  expect(done.refused).toEqual([
    "github.com/jordanr/quill-ui",
    "nonsense",
    "github.com/jordanr/quill-ui",
  ])
  expect(linkForm.schema.safeParse({ url: "you.dev:7590" }).success).toBe(false)
})

test("a row from an old list that is not a link can still be removed", async () => {
  await query("delete from settings where key = 'contact'")
  await query("insert into settings (key, value) values ('contact', $1)", [
    JSON.stringify({ links: ["not a link"] }),
  ])
  expect(await changeLinks([{ url: "not a link", remove: true }])).toMatchObject({
    removed: ["not a link"],
  })
})

test("Add to links adds a link once, and says it is saved both times", async () => {
  await query("delete from settings where key = 'contact'")
  const form = new FormData()
  form.set("url", "https://github.com/jordanr")
  expect(await addLink({}, form)).toEqual({ saved: true })
  form.set("url", "github.com/jordanr/")
  expect(await addLink({}, form)).toEqual({ saved: true })
  expect((await getSetting("contact"))?.links).toEqual([
    { url: "https://github.com/jordanr", kind: "github", onResume: true },
  ])
})

test("saving the contact form keeps the links", async () => {
  await query("delete from settings where key = 'contact'")
  await changeLinks([{ url: "you.dev" }])
  const form = new FormData()
  for (const field of ["name", "email", "phone", "address"]) form.set(field, "")
  form.set("name", "Jordan Rivera")
  expect(await saveContact({}, form)).toEqual({ saved: true })
  expect(await getSetting("contact")).toEqual({
    name: "Jordan Rivera",
    links: [{ url: "you.dev", kind: "site", onResume: true }],
  })
})

test("a link's kind is guessed from its address", () => {
  const kinds = {
    "linkedin.com/in/jordan": "linkedin",
    "https://www.linkedin.com/in/jordan/": "linkedin",
    "uk.linkedin.com/in/jordan": "linkedin",
    "https://linkedin.com/pub/jordan/1/2/3": "linkedin",
    "https://linkedin.com./in/jordan": "linkedin",
    "linkedin.com/mwlite/in/jordan": "linkedin",
    "https://www.linkedin.com/profile/view?id=123": "linkedin",
    "linkedin.com/company/ledgerly": "site",
    "linkedin.com/jobs/view/123": "site",
    "github.com/jordanr": "github",
    "https://www.github.com/jordanr/": "github",
    "github.com/jordanr/quill-ui": "site",
    "github.com/-jordan": "site",
    "gist.github.com/jordanr": "site",
    "x.com/jordanr": "site",
    "twitter.com/jordanr": "site",
    "you.dev": "site",
    "not a link": "site",
  }
  for (const [url, kind] of Object.entries(kinds)) expect(linkKind(url), url).toBe(kind)
})

test("links stored as plain addresses read as rows on the resume, each link once", async () => {
  await query("delete from settings where key = 'contact'")
  await query("insert into settings (key, value) values ('contact', $1)", [
    JSON.stringify({ links: ["github.com/me", "you.dev", "https://www.you.dev/"] }),
  ])
  expect((await getSetting("contact"))?.links).toEqual([
    { url: "github.com/me", kind: "github", onResume: true },
    { url: "you.dev", kind: "site", onResume: true },
  ])
})

test("the daily search waits on a budget only while a search that looks somewhere runs daily", async () => {
  await query("truncate searches, settings cascade")
  expect(await dailySearchNeedsBudget()).toBe(false)

  // A search of only the jobs the user added gives the daily run nothing to do.
  await saveSearch("Mine", { titles: ["Engineer"], sources: [] })
  expect(await dailySearchNeedsBudget()).toBe(false)

  const looking = await saveSearch("Frontend", {
    titles: ["Frontend Engineer"],
    sources: ["remotive"],
  })
  expect(await dailySearchNeedsBudget()).toBe(true)

  await setSearchDaily(looking.id, false)
  expect(await dailySearchNeedsBudget()).toBe(false)
  await setSearchDaily(looking.id, true)

  await setSetting("dailyBudgetUsd", 2)
  expect(await dailySearchNeedsBudget()).toBe(false)
})
