import { pool, query } from "@/lib/db/client"

import { readBoardList } from "./list"
import { hosted, systemApis, type Listing, type System } from "./systems"

export type Board = { system: System; slug: string; name: string }

// Seeding inserts twelve thousand rows, so it runs once per process and is kept across Next's reloads.
const held = globalThis as { provenfitBoardsSeeded?: Promise<void> }

/** Adds the boards from the committed lists that the database does not have yet. */
function seedBoards() {
  held.provenfitBoardsSeeded ??= (async () => {
    for (const system of hosted) {
      const listed = await readBoardList(system)
      await query(
        `insert into boards (system, slug, name)
         select $1, * from unnest($2::text[], $3::text[])
         -- A board the user connected first is stored under its slug; the list knows its name.
         on conflict (system, slug) do update set name = excluded.name where boards.name = boards.slug`,
        [system, listed.map((board) => board.slug), listed.map((board) => board.name)],
      )
    }
  })().catch((error) => {
    held.provenfitBoardsSeeded = undefined
    throw error
  })
  return held.provenfitBoardsSeeded
}

// A careers page is read forty job pages at a time and skips a page that fails, so a job missing from one read
// may still be open. Only a hosted board's API lists every job it has.
const listsEverything = (system: System) => (hosted as readonly System[]).includes(system)

/** A board's prefix in a stored job's external id, for a `like` that reads every character as itself. */
const likePrefix = (board: Board) =>
  `${board.system}:${board.slug}:`.replace(/[\\%_]/g, "\\$&") + "%"

/**
 * Replaces a board's listings with what it lists now, keeping descriptions already fetched for jobs still listed.
 * A hosted board's jobs that it no longer lists are closed, and those it lists again are opened. A read that
 * lists nothing closes nothing: it cannot be told from a board that is broken.
 */
export async function saveBoard(board: Board, listings: Listing[]) {
  const unique = [...new Map(listings.map((listing) => [listing.jobId, listing])).values()]
  const client = await pool.connect()
  try {
    await client.query("begin")
    const { rows } = await client.query<{ job_id: string; description: string | null }>(
      "delete from board_postings where system = $1 and slug = $2 returning job_id, description",
      [board.system, board.slug],
    )
    const described = new Map(rows.map((row) => [row.job_id, row.description]))
    await client.query(
      `insert into board_postings (system, slug, job_id, title, location, remote, url, posted_at, description)
       select $1, $2, * from unnest($3::text[], $4::text[], $5::text[], $6::boolean[], $7::text[], $8::text[], $9::text[])`,
      [
        board.system,
        board.slug,
        unique.map((listing) => listing.jobId),
        unique.map((listing) => listing.title),
        unique.map((listing) => listing.location),
        unique.map((listing) => listing.remote),
        unique.map((listing) => listing.url),
        unique.map((listing) => listing.postedAt),
        unique.map((listing) => listing.description ?? described.get(listing.jobId) ?? null),
      ],
    )
    await client.query(
      "update boards set checked_at = now(), job_count = $3, error = null where system = $1 and slug = $2",
      [board.system, board.slug, unique.length],
    )
    if (unique.length && listsEverything(board.system)) {
      const listed = unique.map((listing) => `${board.system}:${board.slug}:${listing.jobId}`)
      await client.query(
        `update jobs set closed_at = case when external_id = any($2) then null else now() end
         where source = 'companies' and external_id like $1
           and (closed_at is null) = not (external_id = any($2))`,
        [likePrefix(board), listed],
      )
    }
    await client.query("commit")
  } catch (error) {
    await client.query("rollback")
    throw error
  } finally {
    client.release()
  }
}

/** A board that cannot be read keeps no listings: nothing vouches that they are still open. */
async function failBoard(board: Board, error: unknown) {
  const message = error instanceof Error ? error.message : String(error)
  await query("delete from board_postings where system = $1 and slug = $2", [
    board.system,
    board.slug,
  ])
  await query(
    "update boards set checked_at = now(), job_count = null, error = $3 where system = $1 and slug = $2",
    [board.system, board.slug, message.slice(0, 200)],
  )
}

/**
 * Reads every board that is due: never read, read over a day ago with jobs on it, or a week ago when it was empty
 * or failed. Boards the user connected go first. With a time budget, no board starts after it is spent.
 */
export async function refreshBoards(
  options: { budgetMs?: number; limit?: number; atOnce?: number } = {},
) {
  const started = Date.now()
  await seedBoards()
  const due = await query<Board>(
    `select system, slug, name from boards
     where checked_at is null
        or checked_at < now() - case when job_count > 0 then interval '24 hours' else interval '7 days' end
     order by connected desc, checked_at nulls first, random()
     limit $1`,
    [options.limit ?? null],
  )
  const summary = { checked: 0, failed: 0, postings: 0 }
  let next = 0
  const spent = () => options.budgetMs !== undefined && Date.now() - started >= options.budgetMs
  const reader = async () => {
    while (next < due.length && !spent()) {
      const board = due[next++]
      try {
        const listings = await systemApis[board.system].list(board.slug)
        await saveBoard(board, listings)
        summary.checked++
        summary.postings += listings.length
      } catch (error) {
        await failBoard(board, error)
        summary.failed++
      }
    }
  }
  await Promise.all(Array.from({ length: options.atOnce ?? 8 }, reader))
  return { ...summary, remaining: due.length - next }
}
