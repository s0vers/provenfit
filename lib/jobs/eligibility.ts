import type { WorkPlace } from "@/lib/settings/work-place"

export type Eligibility = { verdict: "can" | "cannot" | "unclear"; reason: string | null }

type Posting = { location: string; remote: boolean; description: string }

const regionSpellings: Record<string, string[]> = {
  asia: ["asia", "south asia", "southeast asia", "asia pacific", "asia-pacific", "apac"],
  apac: ["apac", "asia pacific", "asia-pacific", "asia"],
}

const anywhereLocation =
  /^(?:remote[\s,–-]*)?(?:worldwide|anywhere|global(?:ly)?|world ?wide|international|remote anywhere|work from anywhere)$/i

const anywhereSaid =
  /\b(?:globally remote|remote,? any location|remote from any(?:where| country| location)|open to (?:candidates|applicants|people) (?:from |in )?(?:any(?:where| country| location)|all countries|around the world)|anywhere in the world|hire (?:from )?anywhere|fully remote,? worldwide|work(?:ing)? from any country)\b/i

const teamAnywhere =
  /\b(?:(?:from|in) every corner of the world|work(?:ing)? (?:remotely )?from anywhere|(?:prioriti[sz]e|hire for) (?:your )?talent,? not (?:your )?location|hire (?:people )?(?:from )?(?:all over|around) the world)\b/i

const restricted =
  /\b(?:must (?:be )?(?:located|based|residing|reside|live) (?:in|within)|(?:candidates|applicants)? ?(?:must|should) be (?:located|based) (?:in|within)|(?:open|available) (?:only )?to (?:candidates|applicants) (?:based|located|residing) in|authori[sz]ed to work in the (?:u\.?s\.?|united states|uk|eu)|(?:u\.?s\.?|us) citizen(?:ship)? (?:is )?required|must be a (?:u\.?s\.?|us) citizen|unable to hire candidates (?:located )?outside|(?:only|must) (?:be )?(?:eligible|able) to work in|eu citizenship required|right to work in (?:the )?(?:uk|united kingdom|eu|us))\b/i

const noSponsorship =
  /\b(?:(?:not|unable to|cannot|can't|won't|will not|do not|don't|does not)(?: be)?(?: able to)? (?:provide |offer |)?(?:visa )?sponsor(?:ship)?|without (?:current or future )?(?:employer |visa )?sponsorship|no visa sponsorship|sponsorship (?:is )?not (?:available|provided|offered)|relocation (?:assistance |expenses )?will not be provided)\b/i

const sponsorship =
  /\b(?:visa sponsorship (?:is )?(?:available|provided|offered|possible)|(?:we|will|can) (?:provide |offer )?(?:visa )?sponsor(?:ship)?|relocation (?:assistance|support|package|help|bonus)(?! will not)|help(?:s)? (?:you )?(?:with )?relocat(?:e|ion)|sponsor(?:s)? (?:your |a )?(?:work )?visa)\b/i

const plain = (text: string) =>
  text
    .replace(/<[^<>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")

const words = (text: string) => ` ${text.toLowerCase().replace(/[^a-z0-9-]+/g, " ")} `

const names = (text: string, name: string) =>
  name.trim() !== "" && words(text).includes(` ${name.toLowerCase()} `)

function sentenceWith(text: string, pattern: RegExp) {
  const found = pattern.exec(text)
  if (!found) return null
  const start = Math.max(text.lastIndexOf(". ", found.index) + 2, found.index - 160, 0)
  const end = text.indexOf(".", found.index + found[0].length)
  return text.slice(start, end < 0 ? found.index + 160 : Math.min(end, found.index + 200)).trim()
}

const placeOf = (location: string) =>
  location
    .split(/\s*(?:[,;|/]|\band\b)\s*/i)
    .map((part) => part.replace(/^remote\s*[-–:]?\s*/i, "").trim())
    .filter(Boolean)

export function eligibility(posting: Posting, place: WorkPlace): Eligibility {
  const location = posting.location.trim()
  const text = plain(posting.description)
  const home = [place.country, place.city].filter(Boolean)
  const regions = place.remoteRegions.flatMap(
    (region) => regionSpellings[region.toLowerCase()] ?? [region],
  )
  const homeNamed = home.some((name) => names(location, name))

  if (homeNamed && (posting.remote || place.onsiteHome)) return { verdict: "can", reason: null }
  if (place.remoteAnywhere && (anywhereLocation.test(location) || anywhereSaid.test(text)))
    return { verdict: "can", reason: null }
  if (regions.some((region) => names(location, region))) return { verdict: "can", reason: null }

  const limit = sentenceWith(text, restricted)
  const places = placeOf(location).filter((part) => !anywhereLocation.test(part))
  if (!places.length) {
    if (limit && !home.some((name) => names(limit, name)))
      return { verdict: "cannot", reason: `Only for ${limit.replace(/^\W+/, "")}` }
    return { verdict: "unclear", reason: null }
  }

  if (posting.remote && !limit && teamAnywhere.test(text))
    return { verdict: "unclear", reason: null }
  const where =
    places.slice(0, 4).join(", ") + (places.length > 4 ? ` and ${places.length - 4} more` : "")
  if (posting.remote) return { verdict: "cannot", reason: `Remote, ${where} only` }
  if (place.abroadWithSponsorship && sponsorship.test(text) && !noSponsorship.test(text))
    return { verdict: "can", reason: null }
  return { verdict: "cannot", reason: `In ${where}, with no visa sponsorship` }
}
