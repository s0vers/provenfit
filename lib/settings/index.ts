import { z } from "zod"

import { query } from "@/lib/db/client"

import { kindFits, linkAddress, linkList, newLink, sameLinkAt, type LinkKind } from "./links"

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
      // What the user calls themselves under their name on a resume, read from their own.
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

/** One change to the user's links, named by its address: a new row, a new kind or resume choice, or removing it. */
export type LinkEdit = { url: string; kind?: LinkKind; onResume?: boolean; remove?: boolean }

/**
 * Changes the user's links, the one place they are written. A row is found by its address however it is
 * written, so a link is never kept twice; an address with no row becomes one, if it looks like a link. A kind
 * the address cannot be read as is refused. A stored row is changed or removed whatever its address looks like,
 * so an odd one from an old list can still go.
 */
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
    if (!kindFits(next.url, next.kind)) refused.push(edit.url)
    else if (!row) done.added.push(links[links.push(next) - 1].url)
    else if (next.kind !== row.kind || next.onResume !== row.onResume) {
      links[at] = next
      done.changed.push(next.url)
    }
  }
  if (Object.values(done).some((urls) => urls.length))
    await setSetting("contact", { ...contact, links })
  return { ...done, refused }
}
