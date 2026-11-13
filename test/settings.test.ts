import { expect, test } from "vitest"

import { contactForm } from "@/app/forms"
import { query } from "@/lib/db/client"
import { dailySearchNeedsBudget, saveSearch, setSearchDaily } from "@/lib/jobs/searches"
import { clearSetting, getSetting, setSetting, settingsForBrowser } from "@/lib/settings"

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

test("the contact form takes as many links as the user has", () => {
  const links = Array.from({ length: 9 }, (_, index) => `https://site${index}.example.com`)
  const parsed = contactForm.schema.safeParse({
    name: "",
    email: "",
    phone: "",
    address: "",
    links,
  })
  expect(parsed.success).toBe(true)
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
