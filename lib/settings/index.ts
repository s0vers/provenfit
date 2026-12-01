import { z } from "zod"

import { query } from "@/lib/db/client"

import { linkAddress, linkList, newLink, sameLinkAt, type LinkKind } from "./links"
import { workPlace } from "./work-place"

const isTimeZone = (value: string) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value })
    return true
  } catch {
    return false
  }
}

export const setupSteps = ["background", "place", "search", "budget", "notifications"] as const
export type SetupStep = (typeof setupSteps)[number]

const definitions = {
  provider: {
    schema: z.enum(["anthropic", "openai", "google", "openai-compatible"]),
    secret: false,
  },
  apiKey: { schema: z.string().min(1), secret: true },
  modelOffer: {
    schema: z.object({
      id: z.uuid(),
      thread: z.uuid(),
      baseUrl: z.url(),
      model: z.string().optional(),
    }),
    secret: false,
  },
  offeredKey: { schema: z.string().min(1), secret: true },
  baseUrl: { schema: z.url(), secret: false },
  models: {
    schema: z.object({ smart: z.string().min(1), mid: z.string().min(1), fast: z.string().min(1) }),
    secret: false,
  },
  dailyBudgetUsd: { schema: z.number().positive(), secret: false },
  jobAgeLimitDays: { schema: z.number().int().min(1).max(365), secret: false },
  jobsSeenAt: { schema: z.iso.datetime(), secret: false },
  timeZone: { schema: z.string().refine(isTimeZone), secret: false },
  pushUrl: { schema: z.url({ protocol: /^https?$/ }), secret: false },
  githubToken: { schema: z.string().min(1), secret: true },
  githubLogin: { schema: z.string().min(1), secret: false },
  githubRefreshToken: { schema: z.string().min(1), secret: true },
  githubTokenExpiresAt: { schema: z.iso.datetime(), secret: false },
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
  workPlace: { schema: workPlace, secret: false },
  setupSkipped: { schema: z.array(z.enum(setupSteps)), secret: false },
  setupRaised: { schema: z.array(z.enum(setupSteps)), secret: false },
  contact: {
    schema: z.object({
      name: z.string().optional(),
      title: z.string().optional(),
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
export type Contact = SettingValue<"contact">
export type BrowserSettings = {
  [K in SettingKey]: (typeof definitions)[K]["secret"] extends true
    ? { set: boolean }
    : SettingValue<K> | null
}

const keys = Object.keys(definitions) as SettingKey[]

const secretKeys = (Object.keys(definitions) as SettingKey[]).filter(
  (key) => definitions[key].secret,
)

export async function savedSecrets(): Promise<string[]> {
  const rows = await query<{ value: unknown }>("select value from settings where key = any($1)", [
    secretKeys,
  ])
  return rows.flatMap(({ value }) => (typeof value === "string" ? [value] : []))
}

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

export type LinkEdit = { url: string; kind?: LinkKind; onResume?: boolean; remove?: boolean }

export async function changeLinks(edits: LinkEdit[]) {
  const contact = (await getSetting("contact")) ?? {}
  const links = [...(contact.links ?? [])]
  const done = { added: [] as string[], changed: [] as string[], removed: [] as string[] }
  const refused: string[] = []
  for (const edit of edits) {
    const at = sameLinkAt(links, edit.url)
    const row = at < 0 ? null : links[at]
    if (edit.remove) {
      if (row) done.removed.push(...links.splice(at, 1).map((link) => link.url))
      continue
    }
    const address = linkAddress.safeParse(edit.url)
    if (!row && !address.success) {
      refused.push(edit.url)
      continue
    }
    const next = {
      ...(row ?? newLink(address.data!)),
      ...(edit.kind && { kind: edit.kind }),
      ...(edit.onResume !== undefined && { onResume: edit.onResume }),
    }
    if (!row) done.added.push(links[links.push(next) - 1].url)
    else if (next.kind !== row.kind || next.onResume !== row.onResume) {
      links[at] = next
      done.changed.push(next.url)
    }
  }
  if (Object.values(done).some((urls) => urls.length))
    await setSetting("contact", { ...contact, links })
  return { ...done, refused }
}
