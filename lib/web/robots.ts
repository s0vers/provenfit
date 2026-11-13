import { publicFetch } from "./public-fetch"

/** What a site's robots.txt asks of Provenfit, and the sitemaps it names. */
export type SiteRules = { allow: string[]; disallow: string[]; sitemaps: string[] }

// The name Provenfit's requests carry, as a robots.txt would write it.
const agent = "provenfit"
const timeoutMs = 10_000
const keptMs = 60 * 60 * 1000

/** The rules for Provenfit in a robots.txt: the group that names it, else the group for everyone. */
export function parseRobots(text: string): SiteRules {
  const groups = new Map<string, { allow: string[]; disallow: string[] }>()
  const sitemaps: string[] = []
  let named: string[] = []
  let inRules = false
  for (const line of text.split(/\r?\n/)) {
    const [, field, value] = line.match(/^\s*([a-z-]+)\s*:\s*(.*?)\s*(?:#.*)?$/i) ?? []
    const key = field?.toLowerCase()
    if (key === "sitemap") sitemaps.push(value)
    else if (key === "user-agent") {
      // Agent lines in a row share the rules that follow; one after a rule starts a new group.
      if (inRules) named = []
      inRules = false
      named.push(value.toLowerCase())
      if (!groups.has(value.toLowerCase()))
        groups.set(value.toLowerCase(), { allow: [], disallow: [] })
    } else if (key === "allow" || key === "disallow") {
      inRules = true
      // An empty rule forbids nothing.
      if (value) for (const name of named) groups.get(name)![key].push(value)
    }
  }
  const own = [...groups].find(([name]) => name && name !== "*" && agent.includes(name))?.[1]
  return { ...(own ?? groups.get("*") ?? { allow: [], disallow: [] }), sitemaps }
}

/**
 * Whether a rule covers a path. A rule is a path prefix in which * stands for anything and a final $ means the
 * path ends there. Matched piece by piece, not as a regular expression, so a site's rule cannot stall the read.
 */
function covers(rule: string, path: string) {
  const ends = rule.endsWith("$")
  const pieces = (ends ? rule.slice(0, -1) : rule).split("*")
  if (!path.startsWith(pieces[0])) return false
  if (pieces.length === 1) return !ends || path === pieces[0]
  let at = pieces[0].length
  for (const piece of pieces.slice(1, -1)) {
    const found = path.indexOf(piece, at)
    if (found < 0) return false
    at = found + piece.length
  }
  const last = pieces.at(-1)!
  return ends ? path.endsWith(last) && path.length - last.length >= at : path.indexOf(last, at) >= 0
}

/** Whether the rules let a page be read. The longest rule that covers it decides, and a tie allows. */
export function allows(rules: SiteRules, url: URL) {
  const path = url.pathname + url.search
  const longest = (list: string[]) =>
    Math.max(-1, ...list.filter((rule) => covers(rule, path)).map((rule) => rule.length))
  return longest(rules.allow) >= longest(rules.disallow)
}

const read = new Map<string, { at: number; rules: Promise<SiteRules> }>()

/**
 * A site's rules, read from its robots.txt and kept for an hour so a site is asked once however many of its
 * pages are read. A site with no robots.txt, or one that cannot be read, forbids nothing.
 */
export function siteRules(origin: string): Promise<SiteRules> {
  const kept = read.get(origin)
  if (kept && Date.now() - kept.at < keptMs) return kept.rules
  const rules = publicFetch(new URL("/robots.txt", origin), {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; Provenfit/2.0; personal job search)" },
    signal: AbortSignal.timeout(timeoutMs),
  })
    .then(async (response) =>
      parseRobots(response.ok ? (await response.text()).slice(0, 500_000) : ""),
    )
    .catch(() => parseRobots(""))
  read.set(origin, { at: Date.now(), rules })
  return rules
}
