import type { JobPosting, Preferences, Profile } from "@/lib/domain"
import { escapeRegExp } from "@/lib/text"

/** Whether the candidate could take a job at all, decided from where it hires before any model reads it. */
export type Eligibility = {
  verdict: "eligible" | "unclear" | "ineligible"
  reason: string
}

/** Where the candidate lives, in the words postings use. */
export type Home = { country: string; places: string[]; regions: string[] }

const regionNames = new Intl.DisplayNames(["en"], { type: "region" })
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"

/** Every ISO 3166 code Intl names, with its English name. Retired codes ("UK", "DD") give way to current ones. */
const NAMES = new Map(
  [...LETTERS]
    .flatMap((a) => [...LETTERS].map((b) => a + b))
    .flatMap((code): [string, string][] => {
      try {
        const name = regionNames.of(code)
        const current =
          Intl.getCanonicalLocales(`und-${code}`)[0] === `und-${code}`
        return current && name && name !== code && !/\d/.test(name)
          ? [[code, name]]
          : []
      } catch {
        return []
      }
    })
)

/**
 * Spellings boards use for a country, canonical first, where Intl's name alone misses them. Shared with the search's
 * location filter, so a search for one spelling matches the others.
 */
const SPELLINGS: Record<string, string[]> = {
  US: ["united states", "usa", "us", "u.s.", "u.s.a."],
  GB: ["united kingdom", "uk", "u.k.", "britain", "great britain", "england"],
  DE: ["germany", "deutschland"],
  BR: ["brazil", "brasil"],
  MX: ["mexico", "méxico"],
  ES: ["spain", "españa"],
  NZ: ["new zealand", "nz"],
  AE: ["united arab emirates", "uae"],
  NL: ["netherlands", "the netherlands", "holland"],
  CZ: ["czechia", "czech republic"],
  HK: ["hong kong"],
  MO: ["macau", "macao"],
  MM: ["myanmar", "burma"],
  TR: ["turkey", "türkiye", "turkiye"],
  CI: ["ivory coast", "côte d'ivoire", "cote d'ivoire"],
}

/** Every spelling of one country, canonical first. */
const spellingsOf = (code: string) => [
  ...new Set([...(SPELLINGS[code] ?? []), NAMES.get(code)!.toLowerCase()]),
]

/** Every spelling of every country, lowercased, with its code. */
const CODES = new Map(
  [...NAMES.keys()].flatMap((code) =>
    spellingsOf(code).map((name): [string, string] => [name, code])
  )
)
const COUNTRIES = [...CODES.keys()]

/**
 * US states, which US postings often give instead of the country. An abbreviation that is also a country code ("CA",
 * "DE", "IN") is left out, since "Berlin, DE" and "Pune, IN" mean the country. Georgia is left out too, since
 * "Georgia" alone names the country.
 */
const US_STATES = [
  ["alabama", "AL"],
  ["alaska", "AK"],
  ["arizona", "AZ"],
  ["arkansas", "AR"],
  ["california", "CA"],
  ["colorado", "CO"],
  ["connecticut", "CT"],
  ["delaware", "DE"],
  ["florida", "FL"],
  ["hawaii", "HI"],
  ["idaho", "ID"],
  ["illinois", "IL"],
  ["indiana", "IN"],
  ["iowa", "IA"],
  ["kansas", "KS"],
  ["kentucky", "KY"],
  ["louisiana", "LA"],
  ["maine", "ME"],
  ["maryland", "MD"],
  ["massachusetts", "MA"],
  ["michigan", "MI"],
  ["minnesota", "MN"],
  ["mississippi", "MS"],
  ["missouri", "MO"],
  ["montana", "MT"],
  ["nebraska", "NE"],
  ["nevada", "NV"],
  ["new hampshire", "NH"],
  ["new jersey", "NJ"],
  ["new mexico", "NM"],
  ["new york", "NY"],
  ["north carolina", "NC"],
  ["north dakota", "ND"],
  ["ohio", "OH"],
  ["oklahoma", "OK"],
  ["oregon", "OR"],
  ["pennsylvania", "PA"],
  ["rhode island", "RI"],
  ["south carolina", "SC"],
  ["south dakota", "SD"],
  ["tennessee", "TN"],
  ["texas", "TX"],
  ["utah", "UT"],
  ["vermont", "VT"],
  ["virginia", "VA"],
  ["washington", "WA"],
  ["west virginia", "WV"],
  ["wisconsin", "WI"],
  ["wyoming", "WY"],
  ["district of columbia", "DC"],
]
const STATE_NAMES = US_STATES.map(([name]) => name)
const STATE_CODES = new Set(
  US_STATES.map(([, code]) => code).filter((code) => !NAMES.has(code))
)

const ASIA =
  "AF BD BT BN KH CN HK IN ID JP KZ LA MY MV MN MM NP PK PH SG KR LK TW TH VN"
const SOUTH_ASIA = "AF BD BT IN MV NP PK LK"
const SOUTHEAST_ASIA = "BN KH ID LA MY MM PH SG TH VN"
const OCEANIA = "AU NZ"
const EU =
  "AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE"
const EUROPE = `${EU} GB NO CH IS RS UA`
const NORTH_AMERICA = "US CA MX"
const LATAM = "MX BR AR CL CO PE UY CR"
const MIDDLE_EAST = "AE SA QA IL TR"

/** Region words in postings, with the countries each one admits. */
const REGIONS: { words: string[]; countries: string[] }[] = [
  {
    words: ["asia", "apac", "asia pacific", "asia-pacific"],
    countries: `${ASIA} ${OCEANIA}`,
  },
  { words: ["south asia"], countries: SOUTH_ASIA },
  { words: ["southeast asia", "sea"], countries: SOUTHEAST_ASIA },
  { words: ["eu", "eea"], countries: EU },
  { words: ["europe", "uk/eu"], countries: EUROPE },
  { words: ["emea"], countries: `${EUROPE} ${MIDDLE_EAST}` },
  { words: ["north america", "na"], countries: NORTH_AMERICA },
  { words: ["americas"], countries: `${NORTH_AMERICA} ${LATAM}` },
  { words: ["latam", "latin america", "south america"], countries: LATAM },
  { words: ["middle east", "mena", "gcc"], countries: MIDDLE_EAST },
  { words: ["oceania", "anz"], countries: OCEANIA },
  { words: ["africa"], countries: "" },
].map((r) => ({
  words: r.words,
  countries: r.countries.split(" ").filter(Boolean),
}))

const regionWords = (code: string) =>
  REGIONS.filter((r) => r.countries.includes(code)).flatMap((r) => r.words)

/** The ISO 3166 code of a country, from any spelling of it. */
export const countryCode = (name: string) =>
  CODES.get(name.trim().toLowerCase()) ?? null

/** A country's English name, as in "Germany". */
export const countryName = (code: string) => NAMES.get(code) ?? code

/** Every spelling of a country plus the region words that admit it. */
export function placeTerms(place: string): string[] {
  const code = countryCode(place)
  return code ? [...new Set([...spellingsOf(code), ...regionWords(code)])] : []
}

const WORLDWIDE =
  /\b(worldwide|anywhere|global(ly)?|international|all countries|any location)\b/

const words = (text: string) => text.toLowerCase().replace(/[()]/g, " ")
const patterns = new Map<string, RegExp>()
/** The term as a whole word; compiled once, since every posting is checked against every country. */
const wordPattern = (term: string) => {
  let pattern = patterns.get(term)
  if (!pattern) {
    pattern = new RegExp(`(^|[^a-z])${escapeRegExp(term)}(?=[^a-z]|$)`, "g")
    patterns.set(term, pattern)
  }
  pattern.lastIndex = 0
  return pattern
}
const mentions = (text: string, term: string) => wordPattern(term).test(text)

/** Whether a location names a country, as "Samoa" does and a city alone does not. */
export const namesCountry = (location: string) =>
  COUNTRIES.some((country) => mentions(words(location), country))

/**
 * The countries a location names, a US state or its abbreviation ("Austin, TX") counting as the United States, and
 * its words with the states taken out.
 */
function countriesIn(location: string) {
  const found = new Set<string>()
  let text = words(location)
  for (const state of STATE_NAMES)
    if (mentions(text, state)) {
      found.add("US")
      // "New Mexico" and "New Jersey" are not Mexico and Jersey.
      text = text.replace(wordPattern(state), "$1 ")
    }
  for (const [, code] of location.matchAll(/,\s*([A-Z]{2})(?![A-Za-z])/g))
    if (STATE_CODES.has(code)) found.add("US")
  for (const [name, code] of CODES) if (mentions(text, name)) found.add(code)
  return { countries: found, text }
}

/** The country one part of a place names, as a country, a US state, or a state's abbreviation. */
const countryOfPart = (part: string) =>
  CODES.get(part.toLowerCase()) ??
  (STATE_NAMES.includes(part.toLowerCase()) || STATE_CODES.has(part)
    ? "US"
    : null)

/** The candidate's country and places, from their resume location and preferences. Null when no country is named. */
export function homeFrom(
  profile: Profile,
  preferences: Preferences
): Home | null {
  // "Remote (international, must hire in Brazil)" is a note about remote work, not a place.
  const parts = [profile.location, ...preferences.locations]
    .map((l) => l.replace(/\(.*?\)/g, ""))
    .flatMap((l) => l.split(/[,/]|\bor\b/))
    .map((p) => p.trim())
    .filter((p) => p && !/remote|international|anywhere/i.test(p))
  // A named country wins over a state, so "Perth, Australia" is not read as anywhere in the US.
  const code =
    parts.map((p) => CODES.get(p.toLowerCase())).find(Boolean) ??
    parts.map(countryOfPart).find(Boolean)
  if (!code) return null
  const places = parts.map((p) => p.toLowerCase())
  const spellings = spellingsOf(code)
  return {
    country: spellings[0],
    places: [...new Set([...places, ...spellings])],
    regions: regionWords(code),
  }
}

const ANYWHERE = /remote|worldwide|anywhere|global/i

/** The typed location and every other way postings write it. */
export function locationTerms(location: string): string[] {
  const wanted = location.trim().toLowerCase()
  if (!wanted) return []
  return [...new Set([wanted, ...placeTerms(wanted)])]
}

/** Whether a posting is in the typed location, given its terms; remote and worldwide postings always are. */
export function matchesLocation(
  job: Pick<JobPosting, "location">,
  terms: string[]
) {
  if (!terms.length || ANYWHERE.test(job.location)) return true
  const words = new Set(job.location.toLowerCase().split(/[^a-z.]+/))
  const text = job.location.toLowerCase()
  return terms.some((t) => (t.includes(" ") ? text.includes(t) : words.has(t)))
}

/** Where a posting hires, judged against the candidate's home. */
export function eligibility(
  job: Pick<JobPosting, "location" | "remote">,
  home: Home
): Eligibility {
  const { countries, text } = countriesIn(job.location)
  const named = (list: string[]) => list.filter((t) => mentions(text, t))
  const homeCode = countryCode(home.country)

  if (named(home.places).length || (homeCode && countries.has(homeCode)))
    return { verdict: "eligible", reason: `Open to ${job.location}` }
  if (WORLDWIDE.test(text))
    return { verdict: "eligible", reason: "Open worldwide" }
  if (!job.remote)
    return {
      verdict: "ineligible",
      reason: `On-site in ${job.location || "an unstated place"}`,
    }
  const homeRegion = named(home.regions)
  if (homeRegion.length)
    return {
      verdict: "eligible",
      reason: `Open to ${homeRegion[0].toUpperCase()}`,
    }

  if (countries.size || named(REGIONS.flatMap((r) => r.words)).length)
    return { verdict: "ineligible", reason: `Limited to ${job.location}` }
  return {
    verdict: "unclear",
    reason: "Says remote without saying where it hires",
  }
}
