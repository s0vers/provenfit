import { pool, query } from "@/lib/db/client"

import { startsWith } from "../list"
import { settleChanged } from "../save"

import { readBoardList } from "./list"
import { hosted, systemApis, type Listing, type System } from "./systems"

export type Board = { system: System; slug: string; name: string }

const perProcess = globalThis as { provenfitBoardsSeeded?: Promise<void> }

function seedBoards() {
  perProcess.provenfitBoardsSeeded ??= (async () => {
    for (const system of hosted) {
      const listed = await readBoardList(system)
      await query(
        `insert into boards (system, slug, name)
         select $1, * from unnest($2::text[], $3::text[])
         on conflict (system, slug) do update set name = excluded.name where boards.name = boards.slug`,
        [system, listed.map((board) => board.slug), listed.map((board) => board.name)],
      )
    }
  })().catch((error) => {
    perProcess.provenfitBoardsSeeded = undefined
    throw error
  })
  return perProcess.provenfitBoardsSeeded
}

const listsEverything = (system: System) => (hosted as readonly System[]).includes(system)

export async function saveBoard(board: Board, listings: Listing[]) {
  const unique = [...new Map(listings.map((listing) => [listing.jobId, listing])).values()]
  const client = await pool.connect()
  const changed: string[] = []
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
      const closing = await client.query<{ id: string }>(
        `update jobs set closed_at = case when external_id = any($2) then null else now() end
         where source = 'companies' and external_id like $1
           and (closed_at is null) = not (external_id = any($2))
         returning id`,
        [startsWith(`${board.system}:${board.slug}:`), listed],
      )
      changed.push(...closing.rows.map((row) => row.id))
    }
    await client.query("commit")
  } catch (error) {
    await client.query("rollback")
    throw error
  } finally {
    client.release()
  }
  await settleChanged(changed)
}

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
