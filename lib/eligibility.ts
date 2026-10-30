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

/** Every country name Intl knows, lowercased, plus the short forms boards use. */
const COUNTRIES = new Set<string>([
  ...[...LETTERS]
    .flatMap((a) => [...LETTERS].map((b) => a + b))
    .flatMap((code) => {
      try {
        const name = regionNames.of(code)
        return name && name !== code && !/\d/.test(name)
          ? [name.toLowerCase()]
          : []
      } catch {
        return []
      }
    }),
  "usa",
  "us",
  "u.s.",
  "uk",
  "uae",
  "south korea",
  "czech republic",
  "russia",
  "vietnam",
  "hong kong",
  "macau",
])

const ASIA = [
  "afghanistan",
  "bangladesh",
  "bhutan",
  "brunei",
  "cambodia",
  "china",
  "hong kong",
  "india",
  "indonesia",
  "japan",
  "kazakhstan",
  "laos",
  "malaysia",
  "maldives",
  "mongolia",
  "myanmar",
  "nepal",
  "pakistan",
  "philippines",
  "singapore",
  "south korea",
  "sri lanka",
  "taiwan",
  "thailand",
  "vietnam",
]

/**
 * Spellings boards use for one country, canonical name first. Shared with the search's location filter, so
 * a search for one spelling matches the others.
 */
export const COUNTRY_ALIASES: string[][] = [
  ["united states", "usa", "us", "u.s.", "u.s.a."],
  ["united kingdom", "uk", "u.k.", "britain", "great britain", "england"],
  ["germany", "deutschland"],
  ["canada"],
  ["mexico"],
  ["india"],
  ["bangladesh"],
  ["australia"],
  ["new zealand", "nz"],
  ["united arab emirates", "uae"],
  ["netherlands", "the netherlands", "holland"],
  ["czechia", "czech republic"],
]

const EU = [
  "austria",
  "belgium",
  "bulgaria",
  "croatia",
  "cyprus",
  "czechia",
  "denmark",
  "estonia",
  "finland",
  "france",
  "germany",
  "greece",
  "hungary",
  "ireland",
  "italy",
  "latvia",
  "lithuania",
  "luxembourg",
  "malta",
  "netherlands",
  "poland",
  "portugal",
  "romania",
  "slovakia",
  "slovenia",
  "spain",
  "sweden",
]
const EUROPE = [
  ...EU,
  "united kingdom",
  "norway",
  "switzerland",
  "iceland",
  "serbia",
  "ukraine",
]
const NORTH_AMERICA = ["united states", "canada", "mexico"]
const LATAM = [
  "mexico",
  "brazil",
  "argentina",
  "chile",
  "colombia",
  "peru",
  "uruguay",
  "costa rica",
]
const MIDDLE_EAST = [
  "united arab emirates",
  "saudi arabia",
  "qatar",
  "israel",
  "turkey",
]

/** Region words in postings, with the countries each one admits. */
const REGIONS: { words: string[]; countries: string[] }[] = [
  {
    words: ["asia", "apac", "asia pacific", "asia-pacific"],
    countries: [...ASIA, "australia", "new zealand"],
  },
  {
    words: ["south asia"],
    countries: [
      "afghanistan",
      "bangladesh",
      "bhutan",
      "india",
      "maldives",
      "nepal",
      "pakistan",
      "sri lanka",
    ],
  },
  {
    words: ["southeast asia", "sea"],
    countries: [
      "brunei",
      "cambodia",
      "indonesia",
      "laos",
      "malaysia",
      "myanmar",
      "philippines",
      "singapore",
      "thailand",
      "vietnam",
    ],
  },
  { words: ["eu", "eea"], countries: EU },
  { words: ["europe", "uk/eu"], countries: EUROPE },
  { words: ["emea"], countries: [...EUROPE, ...MIDDLE_EAST] },
  { words: ["north america", "na"], countries: NORTH_AMERICA },
  { words: ["americas"], countries: [...NORTH_AMERICA, ...LATAM] },
  { words: ["latam", "latin america", "south america"], countries: LATAM },
  { words: ["middle east", "mena", "gcc"], countries: MIDDLE_EAST },
  { words: ["oceania", "anz"], countries: ["australia", "new zealand"] },
  { words: ["africa"], countries: [] },
]

/** The canonical country name for any spelling, or the spelling itself. */
const canonicalCountry = (name: string) =>
  COUNTRY_ALIASES.find((group) => group.includes(name))?.[0] ?? name

/** Every spelling of a country plus the region words that admit it. */
export function placeTerms(place: string): string[] {
  const country = canonicalCountry(place.trim().toLowerCase())
  const aliases = COUNTRY_ALIASES.find((group) => group[0] === country) ?? []
  const regions = REGIONS.filter((r) => r.countries.includes(country)).flatMap(
    (r) => r.words
  )
  return [...new Set([...aliases, ...regions])]
}

const WORLDWIDE =
  /\b(worldwide|anywhere|global(ly)?|international|all countries|any location)\b/

const words = (text: string) => text.toLowerCase().replace(/[()]/g, " ")
const mentions = (text: string, term: string) =>
  new RegExp(`(^|[^a-z])${escapeRegExp(term)}([^a-z]|$)`).test(text)

/** Whether a location names a country, as "Samoa" does and "Dhaka" does not. */
export const namesCountry = (location: string) =>
  [...COUNTRIES].some((country) => mentions(words(location), country))

/** The candidate's country and places, from their resume location and preferences. Null when no country is named. */
export function homeFrom(
  profile: Profile,
  preferences: Preferences
): Home | null {
  // "Remote (international, must hire in Bangladesh)" is a note about remote work, not a place.
  const places = [profile.location, ...preferences.locations]
    .map((l) => l.replace(/\(.*?\)/g, ""))
    .flatMap((l) => l.split(/[,/]|\bor\b/))
    .map((p) => p.trim().toLowerCase())
    .filter((p) => p && !/remote|international|anywhere/.test(p))
  const named = places.find((p) => COUNTRIES.has(p))
  if (!named) return null
  const country = canonicalCountry(named)
  const aliases = COUNTRY_ALIASES.find((group) => group[0] === country) ?? []
  const regions = REGIONS.filter((r) => r.countries.includes(country)).flatMap(
    (r) => r.words
  )
  return { country, places: [...new Set([...places, ...aliases])], regions }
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
  const text = words(job.location)
  const named = (list: string[]) => list.filter((t) => mentions(text, t))

  if (named(home.places).length)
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

  const elsewhere = [
    ...named([...COUNTRIES]),
    ...named(REGIONS.flatMap((r) => r.words)),
  ]
  if (elsewhere.length)
    return { verdict: "ineligible", reason: `Limited to ${job.location}` }
  return {
    verdict: "unclear",
    reason: "Says remote without saying where it hires",
  }
}
