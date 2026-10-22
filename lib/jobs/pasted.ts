import "server-only"

import { createHash } from "node:crypto"

import { z } from "zod"

import type { JobPosting } from "@/lib/domain"
import { HEADERS, TIMEOUT_MS } from "@/lib/jobs/liveness"
import {
  PrivateAddressError,
  publicFetch,
  type PublicResponse,
} from "@/lib/jobs/public-fetch"
import { generateJson } from "@/lib/llm"
import type { LlmPart } from "@/lib/llm-types"

export type PastedJob =
  | { kind: "link"; url: string }
  | { kind: "text"; text: string }
  | { kind: "file"; name: string; mimeType: string; bytes: Uint8Array }

const PAGE_LIMIT = 30_000
const MIN_PAGE_TEXT = 300
const BODY_LIMIT = 2_000_000
const JSON_LD_LIMIT = 12_000
const MAX_HOPS = 4

const HIDDEN_PAGE =
  "That page did not show the posting to Provenfit. LinkedIn and some boards hide postings from scripts. Paste the posting's text instead."

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
}

function decodeEntities(text: string) {
  return text.replace(
    /&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,
    (match, entity: string) => {
      if (entity[0] !== "#") return ENTITIES[entity.toLowerCase()] ?? match
      const code =
        entity[1] === "x" || entity[1] === "X"
          ? parseInt(entity.slice(2), 16)
          : parseInt(entity.slice(1), 10)
      return code <= 0x10ffff ? String.fromCodePoint(code) : match
    }
  )
}

/**
 * Many boards embed a schema.org JobPosting as JSON-LD, which often holds the full posting when the markup does
 * not. Only JobPosting blocks are kept, each capped, so site-wide JSON-LD cannot push the posting out of the page limit.
 */
function pageText(html: string) {
  const jsonLd = [
    ...html.matchAll(
      /<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi
    ),
  ]
    .map((m) => m[1].trim())
    .filter((block) => block.includes("JobPosting"))
    .map((block) => block.slice(0, JSON_LD_LIMIT))
  const body = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(
      /<(script|style|noscript|template|svg|nav|footer)\b[\s\S]*?<\/\1>/gi,
      " "
    )
    .replace(
      /<\/?(p|div|li|ul|ol|h[1-6]|br|tr|section|article)\b[^>]*>/gi,
      "\n"
    )
    .replace(/<[^>]+>/g, " ")
  return [...jsonLd, decodeEntities(body)]
    .join("\n")
    .replace(/[^\S\n]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .trim()
    .slice(0, PAGE_LIMIT)
}

/** Reads at most BODY_LIMIT bytes, decoded with the charset the page declares, so a windows-1252 page is not garbled. */
async function readBody(response: PublicResponse) {
  const reader = response.body?.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  while (reader && size < BODY_LIMIT) {
    const { value, done } = await reader.read()
    if (done) break
    chunks.push(value)
    size += value.length
  }
  await reader?.cancel().catch(() => undefined)
  const bytes = Buffer.concat(chunks).subarray(0, BODY_LIMIT)
  const head = bytes.subarray(0, 2048).toString("latin1")
  const charset =
    response.headers
      .get("content-type")
      ?.match(/charset=["']?([\w-]+)/i)?.[1] ??
    head.match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1] ??
    "utf-8"
  try {
    return new TextDecoder(charset).decode(bytes)
  } catch {
    return new TextDecoder().decode(bytes)
  }
}

const getJson = async (url: string) => {
  const response = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  return response.ok ? response.json() : null
}
const htmlToText = (html: string) => pageText(html)

type Posted = { title?: string; location?: string; text: string }

/**
 * Hosted boards that render postings in the browser serve a script page with no posting text, so their
 * public posting APIs are read instead. Each entry maps a posting link to that board's API.
 */
const BOARD_APIS: {
  pattern: RegExp
  read: (m: RegExpMatchArray) => Promise<Posted | null>
}[] = [
  {
    pattern: /^https?:\/\/jobs\.ashbyhq\.com\/([^/?#]+)\/([0-9a-f-]{36})/i,
    read: async ([, org, id]) => {
      const board = await getJson(
        `https://api.ashbyhq.com/posting-api/job-board/${org}`
      )
      const job = board?.jobs?.find((j: { id: string }) => j.id === id)
      return (
        job && {
          title: job.title,
          location: job.location,
          text: job.descriptionPlain ?? htmlToText(job.descriptionHtml ?? ""),
        }
      )
    },
  },
  {
    pattern:
      /^https?:\/\/jobs\.(?:eu\.)?lever\.co\/([^/?#]+)\/([0-9a-f-]{36})/i,
    read: async ([url, org, id]) => {
      const job = await getJson(
        `https://api.${url.includes(".eu.") ? "eu." : ""}lever.co/v0/postings/${org}/${id}`
      )
      if (!job) return null
      const lists = (job.lists ?? []).map(
        (l: { text: string; content: string }) =>
          `${l.text}\n${htmlToText(l.content)}`
      )
      return {
        title: job.text,
        location: job.categories?.location,
        text: [job.descriptionPlain, ...lists, job.additionalPlain]
          .filter(Boolean)
          .join("\n\n"),
      }
    },
  },
  {
    pattern:
      /^https?:\/\/(?:job-)?boards\.greenhouse\.io\/([^/?#]+)\/jobs\/(\d+)/i,
    read: async ([, org, id]) => {
      const job = await getJson(
        `https://boards-api.greenhouse.io/v1/boards/${org}/jobs/${id}`
      )
      return (
        job && {
          title: job.title,
          location: job.location?.name,
          text: htmlToText(decodeEntities(job.content ?? "")),
        }
      )
    },
  },
]

async function readBoardApi(url: string) {
  for (const { pattern, read } of BOARD_APIS) {
    const m = url.match(pattern)
    if (!m) continue
    const posted = await read(m).catch(() => null)
    if (posted?.text)
      return [
        posted.title,
        posted.location && `Location: ${posted.location}`,
        posted.text,
      ]
        .filter(Boolean)
        .join("\n")
  }
  return null
}

async function readPage(url: string) {
  if (!/^https?:\/\//i.test(url))
    throw new Error("Paste a link that starts with http:// or https://.")
  const fromApi = await readBoardApi(url)
  if (fromApi && fromApi.length >= MIN_PAGE_TEXT)
    return fromApi.slice(0, PAGE_LIMIT)
  let current = new URL(url)
  let response: PublicResponse | null = null
  // Redirects are followed by hand so every hop is checked, not only the link you pasted.
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    response = await publicFetch(current, {
      headers: HEADERS,
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }).catch((error) => {
      if (error instanceof PrivateAddressError) throw error
      return null
    })
    const location =
      response && response.status >= 300 && response.status < 400
        ? response.headers.get("location")
        : null
    if (!location) break
    current = new URL(location, current)
    response = null
  }
  const text = response?.ok ? pageText(await readBody(response)) : ""
  if (text.length < MIN_PAGE_TEXT) throw new Error(HIDDEN_PAGE)
  return text
}

const PastedPostingSchema = z.object({
  isPosting: z
    .boolean()
    .describe(
      "False unless the input is one job posting, rather than a login wall, a job list, or an article"
    ),
  title: z.string(),
  company: z.string().describe("Empty string when absent"),
  location: z.string().describe("Empty string when absent"),
  remote: z.boolean(),
  salary: z.string().describe("Empty string when absent"),
  description: z
    .string()
    .describe(
      "The posting's full text, copied faithfully, including requirements, responsibilities, and location or eligibility notes"
    ),
})

const SYSTEM = `You read one job posting a candidate found and return its fields.
Copy the description faithfully. Remove only site navigation, cookie banners, and other listings; never summarize, shorten, or reword it.
Never invent a field. Use an empty string for anything the posting does not state.
remote is true only when the posting says the role can be done remotely.`

/** Hashes what was pasted, not the model's copy of it, which can differ between two reads of the same posting. */
const postingId = (input: PastedJob) => {
  const hash = createHash("sha256")
  if (input.kind === "file") hash.update(input.bytes)
  else
    hash.update(
      (input.kind === "link" ? input.url : input.text)
        .replace(/\s+/g, " ")
        .trim()
        .toLowerCase()
    )
  return `pasted-${hash.digest("hex").slice(0, 24)}`
}

/** Reads a link, pasted text, or a posting file into a posting. The id follows the content, so pasting a job twice reuses its cached work. */
export async function readPastedJob(
  input: PastedJob,
  traceId: string
): Promise<JobPosting> {
  const posting: LlmPart =
    input.kind === "link"
      ? { type: "text", text: await readPage(input.url) }
      : input.kind === "text"
        ? { type: "text", text: input.text }
        : input.mimeType === "application/pdf"
          ? { type: "pdf", data: Buffer.from(input.bytes).toString("base64") }
          : { type: "text", text: new TextDecoder().decode(input.bytes) }
  const { value } = await generateJson(PastedPostingSchema, {
    purpose: "extract-posting",
    runId: traceId,
    system: SYSTEM,
    parts: [posting, { type: "text", text: "Return this posting's fields." }],
  })
  if (!value.isPosting)
    throw new Error(
      "That does not look like a job posting. Paste the posting itself, or a link to one job."
    )
  const { title, company, location, remote, salary, description } = value
  return {
    id: postingId(input),
    source: "pasted",
    title,
    company,
    location,
    remote,
    url: input.kind === "link" ? input.url : "",
    description,
    tags: [],
    salary,
    postedAt: "",
  }
}
