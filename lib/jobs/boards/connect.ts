import { query } from "@/lib/db/client"

import { saveBoard } from "./refresh"
import { systemApis, type System } from "./systems"

// An embedded Greenhouse board names its board in `for`; any other board link starts with it.
const boardLinks: Record<System, RegExp> = {
  greenhouse:
    /^https?:\/\/(?:job-)?boards\.greenhouse\.io\/(?:embed\/job_(?:board|app)(?:\/js)?\?(?:[^#]*&)?for=([^&#]+)|(?!embed\b)([^/?#]+))/i,
  lever: /^https?:\/\/jobs\.lever\.co\/([^/?#]+)/i,
  ashby: /^https?:\/\/jobs\.ashbyhq\.com\/([^/?#]+)/i,
}

// Ashby boards are named, so a slug may hold spaces; anything else outside this set is not a board.
const slugShape = /^[a-z0-9][a-z0-9 ._-]{0,79}$/i

/** The board a careers link or a posting link belongs to, or null when it is not on a system Provenfit reads. */
export function boardFromLink(link: string): { system: System; slug: string } | null {
  for (const system of Object.keys(boardLinks) as System[]) {
    const match = link.trim().match(boardLinks[system])
    const raw = match?.[1] ?? match?.[2]
    if (!raw) continue
    try {
      const slug = decodeURIComponent(raw.replace(/\+/g, " ")).trim()
      if (slugShape.test(slug)) return { system, slug }
    } catch {
      // A badly escaped link is not a board.
    }
  }
  return null
}

export class NotABoard extends Error {}

/**
 * Connects a company's job board from any link to it and reads it at once, so its jobs are in the next search.
 * A connected board is read before the listed ones on every refresh.
 */
export async function connectBoard(link: string) {
  const found = boardFromLink(link)
  if (!found) throw new NotABoard("That link is not a Greenhouse, Lever or Ashby job board.")
  const api = systemApis[found.system]
  const listings = await api.list(found.slug).catch(() => {
    throw new NotABoard(`No ${api.label} board answers at that link.`)
  })
  // The systems do not all give a company's name, so the slug stands in until the listed name is known.
  const [board] = await query<{ name: string }>(
    `insert into boards (system, slug, name, connected) values ($1, $2, $2, true)
     on conflict (system, slug) do update set connected = true
     returning name`,
    [found.system, found.slug],
  )
  await saveBoard({ ...found, name: board.name }, listings)
  return { ...found, name: board.name, postings: listings.length }
}
