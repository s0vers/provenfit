import { query } from "@/lib/db/client"

import { findBoard, NotABoard } from "./find"
import { saveBoard } from "./refresh"
import { systemApis } from "./systems"

/**
 * Connects a company's job board from any address of the company and reads it at once, so its jobs are in the
 * next search. A connected board is read before the listed ones on every refresh.
 */
export async function connectBoard(link: string) {
  const found = await findBoard(link)
  const api = systemApis[found.system]
  const listings =
    found.listings ??
    (await api.list(found.slug).catch(() => {
      throw new NotABoard(`No ${api.label} board answers at that link.`)
    }))
  // The hosted systems do not all give a company's name, so the slug stands in until the listed name is known.
  const [board] = await query<{ name: string }>(
    `insert into boards (system, slug, name, connected) values ($1, $2, $3, true)
     on conflict (system, slug) do update set connected = true
     returning name`,
    [found.system, found.slug, found.name ?? found.slug],
  )
  await saveBoard({ system: found.system, slug: found.slug, name: board.name }, listings)
  return { system: found.system, slug: found.slug, name: board.name, postings: listings.length }
}
