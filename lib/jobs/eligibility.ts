import type { WorkPlace } from "@/lib/settings/work-place"

export type Eligibility = { verdict: "can" | "cannot" | "unclear"; reason: string | null }

type Posting = { location: string; remote: boolean; description: string }

const regionSpellings: Record<string, string[]> = {
  asia: ["asia", "south asia", "southeast asia", "asia pacific", "asia-pacific", "apac"],
  apac: ["apac", "asia pacific", "asia-pacific", "asia"],
}

const anywhereWords = new Set([
  "worldwide",
  "world wide",
  "anywhere",
  "anywhere in the world",
  "global",
  "globally",
  "international",
  "the world",
])

const workModes =
  /\b(?:fully|100|remote(?:ly)?|hybrid|on-?site|in-?office|work from home|wfh|only|first|friendly|based|position|role|job|hq|headquarters|head office|main office)\b|%/gi

const countryNames = (() => {
  const named = new Intl.DisplayNames(["en"], { type: "region" })
  const found = new Set<string>()
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
  for (const first of letters)
    for (const second of letters) {
      const code = first + second
      try {
        const name = named.of(code)
        if (name && name !== code && !/unknown/i.test(name)) found.add(name.toLowerCase())
      } catch {
        continue
      }
    }
  return [...found]
})()

const regionPlaces = [
  "europe",
  "european union",
  "latin america",
  "north america",
  "south america",
  "central america",
  "americas",
  "africa",
  "middle east",
  "asia",
  "asia pacific",
  "asia-pacific",
  "south asia",
  "southeast asia",
  "oceania",
  "scandinavia",
  "nordics",
  "england",
  "scotland",
  "wales",
  "united states of america",
]

const shoutedPlaces =
  /(?<![A-Za-z])(?:US|USA|U\.S\.(?:A\.)?|UK|EU|EEA|EMEA|LATAM|LatAm|APAC|AMER|MENA|DACH|ANZ)(?![A-Za-z])/

const anywhereSaid =
  /\b(?:globally remote|remote,? any location|remote from any(?:where| country| location)|open to (?:candidates|applicants|people) (?:from |in )?(?:any(?:where| country| location)|all countries|around the world)|hire (?:from )?anywhere|fully remote,? worldwide)\b/i

const teamAnywhere =
  /\b(?:(?:from|in) every corner of the world|work(?:ing)? (?:remotely )?from anywhere|(?:prioriti[sz]e|hire for) (?:your )?talent,? not (?:your )?location|hire (?:people )?(?:from )?(?:all over|around) the world)\b/i

const restricted =
  /\b(?:must (?:be )?(?:located|based|residing|reside|live) (?:in|within)|(?:candidates|applicants) (?:must|should) be (?:located|based|residing) (?:in|within)|(?:open|available) (?:only )?to (?:candidates|applicants|residents) (?:based |located |residing )?in|(?:legally )?authori[sz]ed to work in|eligible to work in|right to work in|citizen(?:ship)? (?:is )?required|must be a (?:u\.?s\.?|us) citizen|unable to hire candidates (?:located )?outside)\b/i

const timeZoneWords =
  /\b(?:time ?zones?|UTC|GMT|[ECMP][SD]T|CET|CEST|IST|BST|AEST|working hours|overlap)\b/i

const noVisa =
  /\b(?:(?:not|unable to|cannot|can't|won't|will not|do not|don't|does not)(?: be)?(?: able to)? (?:provide |offer )?(?:visa )?sponsor(?:ship)?|without (?:current or future )?(?:employer |visa )?sponsorship|no visa sponsorship|(?:visa )?sponsorship (?:is )?not (?:available|provided|offered))\b/i

const sponsorship =
  /\b(?:visa sponsorship (?:is )?(?:available|provided|offered|possible)|(?:we|will|can) (?:provide |offer )?(?:visa )?sponsor(?:ship)?|relocation (?:assistance|support|package|help|bonus)(?! (?:is |will )?not)|help(?:s)? (?:you )?(?:with )?relocat(?:e|ion)|sponsor(?:s)? (?:your |a )?(?:work )?visa)\b/i

const plain = (text: string) =>
  text
    .replace(/<[^<>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")

const words = (text: string) => ` ${text.toLowerCase().replace(/[^\p{L}\p{N}-]+/gu, " ")} `

const names = (text: string, name: string) => {
  const wanted = name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}-]+/gu, " ")
    .trim()
  return wanted !== "" && words(text).includes(` ${wanted} `)
}

const namesKnownPlace = (text: string) =>
  shoutedPlaces.test(text) ||
  regionPlaces.some((region) => names(text, region)) ||
  countryNames.some((country) => names(text, country))

const sentencesOf = (text: string) => text.split(/(?<=[.!?])\s+|\n+/).filter(Boolean)

const offsetPattern = /\b(?:UTC|GMT)\s*([+\-−])\s*(\d{1,2})(?::?(\d{2}))?/gi

function windowHolds(sentence: string, offset: number) {
  const found = [...sentence.matchAll(offsetPattern)].map(
    ([, sign, hours, minutes]) =>
      (sign === "+" ? 1 : -1) * (Number(hours) + Number(minutes ?? 0) / 60),
  )
  if (!found.length) return false
  if (found.length === 1) return found[0] === offset
  const low = Math.min(...found)
  const high = Math.max(...found)
  return low <= offset && offset <= high
}

function placesIn(location: string) {
  const cleaned = location.replace(/[^\p{L}\p{N}\s,;|/()%&.-]/gu, " ")
  let anywhere = false
  const places: string[] = []
  for (const part of cleaned.split(/\s*[,;|/()]\s*/)) {
    const rest = part
      .replace(workModes, " ")
      .replace(/\s+/g, " ")
      .replace(/^[\s.&-]+|[\s.&-]+$/g, "")
    if (!rest) continue
    if (anywhereWords.has(rest.toLowerCase())) anywhere = true
    else places.push(rest)
  }
  return { anywhere, places }
}

function limitReason(sentence: string) {
  const from = sentence.search(
    /\b(?:candidates|applicants|you|this|must|open|only|authori|eligible|right|unable)\b/i,
  )
  const kept = (from > 0 ? sentence.slice(from) : sentence)
    .replace(/[.!?]+$/, "")
    .replace(/^((?:candidates|applicants) )(?:must|should) be /i, "$1")
    .trim()
  const phrased = /^(?:candidates|applicants)\b/i.test(kept)
    ? `Only for ${kept.charAt(0).toLowerCase()}${kept.slice(1)}`
    : kept.charAt(0).toUpperCase() + kept.slice(1)
  return phrased.length > 140 ? `${phrased.slice(0, 137).trimEnd()}...` : phrased
}

const anywhereWithin = /\banywhere (?:in|within|across|from) (?!the world\b)/gi

export function eligibility(posting: Posting, place: WorkPlace, utcOffset?: number): Eligibility {
  const text = plain(posting.description)
  const open = text.replace(anywhereWithin, "only in ")
  const home = [place.country, place.city].filter(Boolean)
  const regions = place.remoteRegions.flatMap(
    (region) => regionSpellings[region.toLowerCase()] ?? [region],
  )
  const atHome = (part: string) => home.some((name) => names(part, name))
  const inRegion = (part: string) => regions.some((region) => names(part, region))
  const { anywhere, places } = placesIn(posting.location)
  const remote = posting.remote || /remote/i.test(posting.location)

  if (places.some(atHome) && (remote || place.onsiteHome)) return { verdict: "can", reason: null }
  if (place.remoteAnywhere && (anywhere || anywhereSaid.test(open)))
    return { verdict: "can", reason: null }
  if (places.some(inRegion)) return { verdict: "can", reason: null }

  const lines = sentencesOf(text)
  if (
    utcOffset !== undefined &&
    lines.some((line) => timeZoneWords.test(line) && windowHolds(line, utcOffset))
  )
    return { verdict: "can", reason: null }

  const limit = lines
    .map((line) => {
      const found = restricted.exec(line)
      return found ? line.slice(found.index, found.index + 160) : null
    })
    .find(
      (clause): clause is string =>
        clause !== null && !(timeZoneWords.test(clause) && !namesKnownPlace(clause)),
    )
  if (limit) {
    if (atHome(limit) || inRegion(limit)) return { verdict: "can", reason: null }
    if (!places.length && namesKnownPlace(limit))
      return { verdict: "cannot", reason: limitReason(limit) }
  }

  if (!places.length) return { verdict: "unclear", reason: null }

  const where =
    places.slice(0, 4).join(", ") + (places.length > 4 ? ` and ${places.length - 4} more` : "")
  if (remote) {
    if (!limit && teamAnywhere.test(open)) return { verdict: "unclear", reason: null }
    return { verdict: "cannot", reason: `Remote, ${where} only` }
  }
  if (place.abroadWithSponsorship && sponsorship.test(text) && !noVisa.test(text))
    return { verdict: "can", reason: null }
  return { verdict: "cannot", reason: `In ${where}, with no visa sponsorship` }
}
