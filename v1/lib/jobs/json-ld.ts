import {
  isoDate,
  mentionsRemote,
  type PostingFields,
} from "@/lib/jobs/posting-fields"
import { decodeEntities, htmlToText } from "@/lib/text"

type Node = Record<string, unknown>

const isNode = (value: unknown): value is Node =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const list = (value: unknown): unknown[] =>
  value === undefined || value === null
    ? []
    : Array.isArray(value)
      ? value
      : [value]

const str = (value: unknown): string =>
  typeof value === "string"
    ? decodeEntities(value).trim()
    : typeof value === "number"
      ? String(value)
      : isNode(value)
        ? str(value.name)
        : ""

/**
 * The bodies of a page's `<script type="application/ld+json">` blocks. Each search starts where the last block
 * ended, so a page full of unclosed script tags is read once.
 */
function jsonLdBlocks(html: string) {
  const blocks: string[] = []
  const lower = html.toLowerCase()
  const opener = /<script\b[^<>]*>/gi
  for (let open = opener.exec(html); open; open = opener.exec(html)) {
    const close = lower.indexOf("</script", opener.lastIndex)
    const end = close < 0 ? html.length : close
    if (/application\/ld\+json/i.test(open[0]))
      blocks.push(html.slice(opener.lastIndex, end))
    opener.lastIndex = end
  }
  return blocks
}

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

const JOB_POSTING = /^(?:schema:|https?:\/\/schema\.org\/)?JobPosting$/

/** Every JobPosting in the data: top level, in an array, in @graph, or nested as a page's mainEntity. */
function* jobPostings(value: unknown, depth = 0): Generator<Node> {
  if (depth > 6) return
  for (const item of list(value)) {
    if (!isNode(item)) continue
    if (list(item["@type"]).some((t) => JOB_POSTING.test(str(t)))) yield item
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
        .filter(Boolean)
    ),
  ].join(", ")
}

const PER: Record<string, string> = {
  HOUR: "an hour",
  DAY: "a day",
  WEEK: "a week",
  MONTH: "a month",
  YEAR: "a year",
}

function salary(value: unknown) {
  if (!isNode(value)) return str(value)
  const amount = isNode(value.value) ? value.value : { value: value.value }
  const figure = (n: unknown) =>
    typeof n === "number" ? n.toLocaleString("en-US") : str(n)
  const range = [amount.minValue, amount.maxValue]
    .map(figure)
    .filter(Boolean)
    .join("–")
  const sum = range || figure(amount.value)
  if (!sum) return ""
  return [str(value.currency), sum, PER[str(amount.unitText).toUpperCase()]]
    .filter(Boolean)
    .join(" ")
}

function fields(job: Node): PostingFields {
  const remote = list(job.jobLocationType).some(
    (t) => str(t).toUpperCase() === "TELECOMMUTE"
  )
  const places = [...new Set(list(job.jobLocation).map(place).filter(Boolean))]
  const eligible = list(job.applicantLocationRequirements)
    .map(str)
    .filter(Boolean)
  const location =
    places.join("; ") ||
    (remote
      ? `Remote${eligible.length ? ` (${eligible.join(", ")})` : ""}`
      : "")
  const description = str(job.description)
  return {
    title: str(job.title) || str(job.name),
    company: list(job.hiringOrganization).map(str).find(Boolean) ?? "",
    location,
    remote: remote || mentionsRemote(location),
    salary: salary(job.baseSalary),
    postedAt: isoDate(str(job.datePosted)),
    // Some sites escape the description's HTML once more, so entities are decoded before tags are read.
    description: htmlToText(description),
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

export type JsonLdPosting = { posting: PostingFields; closed: boolean }

/**
 * The page's schema.org JobPosting, read from its JSON-LD: the one whose url is the page, else the one with the
 * longest description. closed is true when its validThrough has passed.
 */
export function jobPostingFromJsonLd(
  html: string,
  page?: URL
): JsonLdPosting | null {
  const jobs = jsonLdBlocks(html).flatMap((block) => [
    ...jobPostings(parseBlock(block)),
  ])
  const job =
    jobs.find((j) => isPage(j.url, page)) ??
    jobs
      .map((j) => ({ j, length: fields(j).description.length }))
      .sort((a, b) => b.length - a.length)[0]?.j
  if (!job) return null
  const until = new Date(str(job.validThrough) || NaN)
  return { posting: fields(job), closed: until.getTime() < Date.now() }
}
