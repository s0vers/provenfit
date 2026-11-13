import { z } from "zod"

import { query } from "@/lib/db/client"

import { linkList } from "./links"

const isTimeZone = (value: string) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value })
    return true
  } catch {
    return false
  }
}

/** The steps of getting started that the agent brings up in the conversation, in the order it asks. */
export const setupSteps = ["background", "search", "budget", "notifications"] as const
export type SetupStep = (typeof setupSteps)[number]

// Everything the user configures. A secret can be written and used on the server but is never sent to the browser.
const definitions = {
  provider: {
    schema: z.enum(["anthropic", "openai", "google", "openai-compatible"]),
    secret: false,
  },
  apiKey: { schema: z.string().min(1), secret: true },
  baseUrl: { schema: z.url(), secret: false },
  models: {
    schema: z.object({ smart: z.string().min(1), mid: z.string().min(1), fast: z.string().min(1) }),
    secret: false,
  },
  dailyBudgetUsd: { schema: z.number().positive(), secret: false },
  // How many days a job stays listed after it was first seen, unless pinned or applied for. Unset, it is 21.
  jobAgeLimitDays: { schema: z.number().int().min(1).max(365), secret: false },
  timeZone: { schema: z.string().refine(isTimeZone), secret: false },
  // The ntfy topic address notifications are posted to. Anyone who knows it can read them.
  pushUrl: { schema: z.url({ protocol: /^https?$/ }), secret: false },
  // A GitHub personal access token, so the user's private repositories can be read, and whose it is.
  githubToken: { schema: z.string().min(1), secret: true },
  githubLogin: { schema: z.string().min(1), secret: false },
  // Access from signing in runs out after eight hours. This renews it, once, and when the access runs out.
  githubRefreshToken: { schema: z.string().min(1), secret: true },
  githubTokenExpiresAt: { schema: z.iso.datetime(), secret: false },
  // A sign-in the user has started and not finished: the code they were shown, and what GitHub needs to be
  // asked whether they have entered it. Kept here so it outlives a restart.
  githubSignIn: {
    schema: z.object({
      userCode: z.string(),
      verificationUri: z.string(),
      expiresAt: z.iso.datetime(),
      deviceCode: z.string(),
      interval: z.number(),
      askedAt: z.iso.datetime(),
    }),
    secret: true,
  },
  // The getting-started steps the user turned down, so the agent does not bring them up again.
  setupSkipped: { schema: z.array(z.enum(setupSteps)), secret: false },
  // The getting-started steps the agent has already brought up, so each is raised once and never nagged about.
  setupRaised: { schema: z.array(z.enum(setupSteps)), secret: false },
  // Hidden from the AI provider by lib/ai/placeholders and put back when a document is rendered.
  contact: {
    schema: z.object({
      name: z.string().optional(),
      email: z.string().optional(),
      phone: z.string().optional(),
      address: z.string().optional(),
      links: linkList.optional(),
    }),
    secret: false,
  },
} as const

type SettingKey = keyof typeof definitions
export type SettingValue<K extends SettingKey> = z.infer<(typeof definitions)[K]["schema"]>
/** The details that go at the top of a written document, and that no model is ever shown. */
export type Contact = SettingValue<"contact">
export type BrowserSettings = {
  [K in SettingKey]: (typeof definitions)[K]["secret"] extends true
    ? { set: boolean }
    : SettingValue<K> | null
}

const keys = Object.keys(definitions) as SettingKey[]

export async function getSetting<K extends SettingKey>(key: K): Promise<SettingValue<K> | null> {
  const [row] = await query<{ value: unknown }>("select value from settings where key = $1", [key])
  return row ? (definitions[key].schema.parse(row.value) as SettingValue<K>) : null
}

export async function setSetting<K extends SettingKey>(key: K, value: SettingValue<K>) {
  const parsed = definitions[key].schema.parse(value)
  await query(
    `insert into settings (key, value) values ($1, $2)
     on conflict (key) do update set value = $2, updated_at = now()`,
    [key, JSON.stringify(parsed)],
  )
}

export async function clearSetting(key: SettingKey) {
  await query("delete from settings where key = $1", [key])
}

export async function settingsForBrowser(): Promise<BrowserSettings> {
  const rows = await query<{ key: SettingKey; value: unknown }>("select key, value from settings")
  const stored = new Map(rows.map((row) => [row.key, row.value]))
  return Object.fromEntries(
    keys.map((key) => [
      key,
      definitions[key].secret ? { set: stored.has(key) } : (stored.get(key) ?? null),
    ]),
  ) as BrowserSettings
}
