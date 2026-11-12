import {
  countryCode,
  countryName,
  type Home,
  namesCountry,
} from "@/lib/eligibility"
import type { BoardFetch } from "@/lib/jobs/boards"
import type { Liveness } from "@/lib/jobs/liveness"
import type { PostingFields } from "@/lib/jobs/posting-fields"

/**
 * A board that hires in a few countries only, searched when the candidate ticks it. Its links are read and checked
 * through the board's own API, since such a board's pages often turn crawlers away.
 */
export type RegionalBoard = {
  name: string
  /** The ISO 3166 codes of the countries it hires in. */
  countries: string[]
  /** A posting's page, with the posting's id as the first group. */
  link: RegExp
  /**
   * A pasted link's posting, or null when the board no longer lists it. Absent when the API cannot look up one
   * posting, so a pasted link is read from its page.
   */
  read?: (id: string, get: BoardFetch) => Promise<PostingFields | null>
  /** Whether a posting is still open, from its id or the whole link. */
  check: (id: string, url: string) => Promise<Liveness>
}

/** Whether the board hires in the candidate's country. */
export function hiresIn(
  board: Pick<RegionalBoard, "countries">,
  home: Home | null
) {
  const code = home && countryCode(home.country)
  return Boolean(code && board.countries.includes(code))
}

/**
 * A posting's place on a one-country board, which often names only the city. The country is added for the
 * eligibility check to read, unless the posting names another one.
 */
export function inCountry(code: string, location: string) {
  const where = location.trim()
  if (!where) return countryName(code)
  return namesCountry(where) ? where : `${where}, ${countryName(code)}`
}
