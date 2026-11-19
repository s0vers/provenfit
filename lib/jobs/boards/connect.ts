import { query } from "@/lib/db/client"

import { findBoard, NotABoard } from "./find"
import { saveBoard } from "./refresh"
import { systemApis } from "./systems"

export async function connectBoard(link: string) {
  const found = await findBoard(link)
  const api = systemApis[found.system]
  const listings =
    found.listings ??
    (await api.list(found.slug).catch(() => {
      throw new NotABoard(`No ${api.label} board answers at that link.`)
    }))
  const [board] = await query<{ name: string }>(
    `insert into boards (system, slug, name, connected) values ($1, $2, $3, true)
     on conflict (system, slug) do update set connected = true
     returning name`,
    [found.system, found.slug, found.name ?? found.slug],
  )
  await saveBoard({ system: found.system, slug: found.slug, name: board.name }, listings)
  return { system: found.system, slug: found.slug, name: board.name, postings: listings.length }
}
