import { readFile } from "node:fs/promises"
import path from "node:path"

/**
 * The company boards the "companies" source reads, one committed CSV per applicant tracking system:
 * data/ats-boards/<ats>.csv, a `slug,name` header, then one board a line. A committed file ships with the app, works
 * offline, and shows each refresh as a diff; the ats_boards table is seeded from it and keeps what changes per read.
 * scripts/import-ats-boards.mjs and scripts/harvest-boards.mjs write it.
 */
export type ListedBoard = { slug: string; name: string }

const field = (s: string) =>
  /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s

/** One CSV line's fields. A quoted field may hold commas and doubled quotes. */
function fields(line: string) {
  const out: string[] = []
  let i = 0
  while (i <= line.length) {
    if (line[i] === '"') {
      let value = ""
      i++
      while (i < line.length) {
        if (line[i] === '"' && line[i + 1] === '"') {
          value += '"'
          i += 2
        } else if (line[i] === '"') {
          i++
          break
        } else value += line[i++]
      }
      out.push(value)
      i = line.indexOf(",", i) + 1 || line.length + 1
    } else {
      const comma = line.indexOf(",", i)
      const end = comma === -1 ? line.length : comma
      out.push(line.slice(i, end))
      i = end + 1
    }
  }
  return out
}

export function parseBoardList(text: string): ListedBoard[] {
  return text
    .split(/\r?\n/)
    .slice(1)
    .filter((line) => line.trim())
    .map((line) => {
      const [slug = "", name = ""] = fields(line)
      return { slug: slug.trim(), name: name.trim() || slug.trim() }
    })
    .filter((b) => b.slug)
}

/** The list as its file holds it: sorted by slug, one board per slug whatever its case. */
export function formatBoardList(boards: ListedBoard[]) {
  const bySlug = new Map<string, ListedBoard>()
  for (const b of boards)
    if (!bySlug.has(b.slug.toLowerCase())) bySlug.set(b.slug.toLowerCase(), b)
  const sorted = [...bySlug.values()].sort((a, b) =>
    a.slug.localeCompare(b.slug)
  )
  return (
    [
      "slug,name",
      ...sorted.map((b) => `${field(b.slug)},${field(b.name)}`),
    ].join("\n") + "\n"
  )
}

export const boardListPath = (ats: string, root = process.cwd()) =>
  path.join(root, "data", "ats-boards", `${ats}.csv`)

export async function readBoardList(ats: string, root?: string) {
  return parseBoardList(await readFile(boardListPath(ats, root), "utf8"))
}

/** The hosts each system serves its public boards from, as the Common Crawl index is asked for them. */
export const BOARD_HOSTS = {
  greenhouse: ["boards.greenhouse.io", "job-boards.greenhouse.io"],
  lever: ["jobs.lever.co"],
  ashby: ["jobs.ashbyhq.com"],
} as const

// An embedded Greenhouse board names its board in `for`; any other board link starts with it.
const BOARD_URLS: Record<keyof typeof BOARD_HOSTS, RegExp> = {
  greenhouse:
    /^https?:\/\/(?:job-)?boards\.greenhouse\.io\/(?:embed\/job_(?:board|app)(?:\/js)?\?(?:[^#]*&)?for=([^&#]+)|(?!embed\b)([^/?#]+))/i,
  lever: /^https?:\/\/jobs\.lever\.co\/([^/?#]+)/i,
  ashby: /^https?:\/\/jobs\.ashbyhq\.com\/([^/?#]+)/i,
}

// Ashby boards are named, so a slug may hold spaces; anything else outside this set is not a board.
const SLUG = /^[a-z0-9][a-z0-9 ._-]{0,79}$/i

/** The board a crawled link belongs to, or null when the link is not on a board. */
export function boardSlug(ats: keyof typeof BOARD_HOSTS, url: string) {
  const m = url.match(BOARD_URLS[ats])
  const raw = m?.[1] ?? m?.[2]
  if (!raw) return null
  let slug: string
  try {
    slug = decodeURIComponent(raw.replace(/\+/g, " ")).trim()
  } catch {
    return null
  }
  return SLUG.test(slug) ? slug : null
}
