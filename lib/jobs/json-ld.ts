import { decodeEntities, elements, htmlToText } from "@/lib/web/html"

import { isoDate, mentionsRemote, type PostingFields } from "./posting"

type Node = Record<string, unknown>

const isNode = (value: unknown): value is Node =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const list = (value: unknown): unknown[] =>
  value === undefined || value === null ? [] : Array.isArray(value) ? value : [value]

const str = (value: unknown): string =>
  typeof value === "string"
    ? decodeEntities(value).trim()
    : typeof value === "number"
      ? String(value)
      : isNode(value)
        ? str(value.name)
        : ""

/** Sites often break JSON with raw line breaks inside strings or wrap it in a comment; both are repaired. */
function parseBlock(block: string): unknown {
  const body = block.trim().replace(/^(?:<!--|<!\[CDATA\[)|(?:-->|\]\]>)$/g, "")
  try {
    return JSON.parse(body)
  } catch {
    try {
      return JSON.parse(body.replace(/[\u0000-\u001f]+/g, " "))
    } catch {
      return null
    }
  }
}

const jobPostingType = /^(?:schema:|https?:\/\/schema\.org\/)?JobPosting$/

/** Every JobPosting in the data: top level, in an array, in @graph, or nested as a page's mainEntity. */
function* jobPostings(value: unknown, depth = 0): Generator<Node> {
  if (depth > 6) return
  for (const item of list(value)) {
    if (!isNode(item)) continue
    if (list(item["@type"]).some((type) => jobPostingType.test(str(type)))) yield item
    else
      for (const child of Object.values(item))
        if (typeof child === "object") yield* jobPostings(child, depth + 1)
  }
}

const place = (value: unknown) => {
  if (!isNode(value)) return str(value)
  const address = value.address
  if (!isNode(address)) return str(address) || str(value.name)
  return [
    ...new Set(
      [address.addressLocality, address.addressRegion, address.addressCountry]
        .map(str)
        .filter(Boolean),
    ),
  ].join(", ")
}

const per: Record<string, string> = {
  HOUR: "an hour",
  DAY: "a day",
  WEEK: "a week",
  MONTH: "a month",
  YEAR: "a year",
}

function salary(value: unknown) {
  if (!isNode(value)) return str(value)
  const amount = isNode(value.value) ? value.value : { value: value.value }
  const figure = (n: unknown) => (typeof n === "number" ? n.toLocaleString("en-US") : str(n))
  const range = [amount.minValue, amount.maxValue].map(figure).filter(Boolean).join("–")
  const sum = range || figure(amount.value)
  if (!sum) return ""
  return [str(value.currency), sum, per[str(amount.unitText).toUpperCase()]]
    .filter(Boolean)
    .join(" ")
}

function fields(job: Node): PostingFields {
  const remote = list(job.jobLocationType).some((type) => str(type).toUpperCase() === "TELECOMMUTE")
  const places = [...new Set(list(job.jobLocation).map(place).filter(Boolean))]
  const eligible = list(job.applicantLocationRequirements).map(str).filter(Boolean)
  const location =
    places.join("; ") ||
    (remote ? `Remote${eligible.length ? ` (${eligible.join(", ")})` : ""}` : "")
  return {
    title: str(job.title) || str(job.name),
    company: list(job.hiringOrganization).map(str).find(Boolean) ?? "",
    location,
    remote: remote || mentionsRemote(location),
    salary: salary(job.baseSalary),
    postedAt: isoDate(str(job.datePosted)),
    // Some sites escape the description's HTML once more, so entities are decoded before tags are read.
    description: htmlToText(str(job.description)),
  }
}

const path = (url: URL) => `${url.host}${url.pathname.replace(/\/+$/, "")}`

/** Whether a JobPosting's url is the page it sits on, so a page that also lists related jobs gives its own. */
function isPage(value: unknown, page: URL | undefined) {
  if (!page || !str(value)) return false
  try {
    return path(new URL(str(value), page)) === path(page)
  } catch {
    return false
  }
}

const declared = (html: string) =>
  [...elements(html, ["script"])]
    .filter((script) => /application\/ld\+json/i.test(script.open))
    .flatMap((script) => [...jobPostings(parseBlock(script.body))])

const closed = (job: Node) => new Date(str(job.validThrough) || NaN).getTime() < Date.now()

/** Every open JobPosting a page declares that links to a page of its own, as a careers page listing jobs does. */
export function jobPostingsFromJsonLd(
  html: string,
  page: URL,
): { url: string; posting: PostingFields }[] {
  return declared(html)
    .filter((job) => !closed(job) && URL.canParse(str(job.url), page))
    .map((job) => ({ url: new URL(str(job.url), page).href, posting: fields(job) }))
}

/**
 * The page's schema.org JobPosting, read from its JSON-LD: the one whose url is the page, else the one with the
 * longest description. closed is true when its validThrough date has passed.
 */
export function jobPostingFromJsonLd(
  html: string,
  page?: URL,
): { posting: PostingFields; closed: boolean } | null {
  const jobs = declared(html)
  const job =
    jobs.find((candidate) => isPage(candidate.url, page)) ??
    jobs
      .map((candidate) => ({ candidate, length: fields(candidate).description.length }))
      .sort((a, b) => b.length - a.length)[0]?.candidate
  if (!job) return null
  return { posting: fields(job), closed: closed(job) }
}
