import { expect, test } from "vitest"

import { contactForm } from "@/app/forms"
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
