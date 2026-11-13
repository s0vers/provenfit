import { z } from "zod"

import { stages, type Stage } from "@/lib/applications/stages"
import { query } from "@/lib/db/client"
import { getSetting } from "@/lib/settings"

import { systemApis, type System } from "./boards/systems"
import type { Status } from "./requirement"
import { sourceNames, type SourceId } from "./sources"

/** The one place each job sits, worked out when it is read from what is stored. */
export const shelves = ["listed", "older", "closed", "unfit"] as const
export type Shelf = (typeof shelves)[number]

const ageLimitWhenUnset = 21

/** How many days a job stays listed after it was first seen, unless it is pinned or applied for. */
export async function ageLimitDays() {
  return (await getSetting("jobAgeLimitDays")) ?? ageLimitWhenUnset
}

/**
 * The shelf of the job `j` with its application `a`, as SQL. The first rule that applies decides: the user said it
 * is not a fit; they pinned it or applied for it; its board closed it; it was first seen longer ago than the age
 * limit, given as the parameter `age`; otherwise it is listed. Today, the daily run and the Jobs page share it.
 */
export const shelfOf = (age: string) => `case
  when exists (select 1 from feedback f
               where f.subject_kind = 'job' and f.subject_id = j.id and f.verdict = 'unfit') then 'unfit'
  when j.pinned_at is not null or a.stage <> 'rejected' then 'listed'
  when j.closed_at is not null then 'closed'
  when j.first_seen_at < now() - make_interval(days => ${age}) then 'older'
  else 'listed' end`

export const jobFilters = z.object({
  shelf: z.enum(shelves).default("listed"),
  searchId: z.uuid().optional(),
  stage: z.enum([...stages, "none"]).optional(),
  proof: z.enum(["all_proven", "some_open", "not_reviewed"]).optional(),
  /** A feed's id, "pasted", or a company board as "board:<system>:<slug>". */
  source: z.string().min(1).max(300).optional(),
  remote: z.boolean().optional(),
  salaryStated: z.boolean().optional(),
  postedWithinDays: z.union([z.literal(7), z.literal(14), z.literal(30)]).optional(),
  sort: z.enum(["rank", "date"]).default("rank"),
})
export type JobFilters = z.infer<typeof jobFilters>

// A date cursor is the time as Postgres writes it, which keeps the microseconds a JavaScript date would drop.
export const jobCursor = z.discriminatedUnion("sort", [
  z.object({ sort: z.literal("rank"), rank: z.number(), id: z.uuid() }),
  z.object({ sort: z.literal("date"), postedAt: z.string().max(40), id: z.uuid() }),
])
export type JobCursor = z.infer<typeof jobCursor>

export type JobListRow = {
  jobId: string
  title: string
  company: string
  location: string
  url: string
  /** "Remotive", "Stripe (Greenhouse)", "Acme (careers page)" or "Added by you". */
  sourceLabel: string
  rank: number
  note: string | null
  proof: Status[] | null
  stage: Stage | null
  searches: string[]
  postedAt: string
  firstSeenAt: string
  shelf: Shelf
  closed: boolean
  pinned: boolean
}

/** A like pattern for text that starts with `prefix`, every character of it read as itself. */
export const startsWith = (prefix: string) => `${prefix.replace(/[\\%_]/g, "\\$&")}%`

const sourceLabel = (row: {
  source: string
  company: string
  system: string | null
  board: string | null
}) => {
  if (row.source === "pasted") return "Added by you"
  if (row.source !== "companies") return sourceNames[row.source as SourceId] ?? row.source
  if (row.system === "site") return `${row.company} (careers page)`
  const system = systemApis[row.system as System]?.label ?? row.system
  return `${row.board ?? row.company} (${system})`
}

// A posting's statuses in the order its review lists them, or null before it is reviewed.
const proofOf = `(select array_agg(one->>'status' order by position)
  from jsonb_array_elements(j.review->'requirements') with ordinality as each(one, position))`

/**
 * One page of jobs on a shelf, filtered and sorted, after the cursor `after`. Paging is by keyset, so a job is
 * shown once however far the user scrolls, unless a rerank moves it across the cursor between two pages.
 */
export async function listJobs(
  filters: JobFilters,
  after: JobCursor | null,
  limit: number,
): Promise<{ rows: JobListRow[]; next: JobCursor | null }> {
  const values: unknown[] = [await ageLimitDays(), filters.shelf]
  const param = (value: unknown) => `$${values.push(value)}`
  const where = [`${shelfOf("$1")} = $2`]
  if (filters.searchId)
    where.push(
      `exists (select 1 from matches m where m.job_id = j.id and m.search_id = ${param(filters.searchId)})`,
    )
  if (filters.stage === "none") where.push("a.stage is null")
  else if (filters.stage) where.push(`a.stage = ${param(filters.stage)}`)
  const unproven = `exists (select 1 from jsonb_array_elements(j.review->'requirements') one
                             where one->>'status' <> 'proven')`
  if (filters.proof === "not_reviewed") where.push("j.review is null")
  else if (filters.proof === "all_proven")
    where.push(
      `j.review is not null and jsonb_array_length(j.review->'requirements') > 0 and not ${unproven}`,
    )
  else if (filters.proof === "some_open") where.push(`j.review is not null and ${unproven}`)
  if (filters.source?.startsWith("board:"))
    where.push(
      `j.source = 'companies' and j.external_id like ${param(startsWith(`${filters.source.slice(6)}:`))}`,
    )
  else if (filters.source) where.push(`j.source = ${param(filters.source)}`)
  if (filters.remote) where.push("j.posting->>'remote' = 'true'")
  if (filters.salaryStated) where.push("coalesce(j.posting->>'salary', '') <> ''")
  if (filters.postedWithinDays)
    where.push(`j.posted_at >= now() - make_interval(days => ${param(filters.postedWithinDays)})`)

  const byDate = filters.sort === "date"
  if (after?.sort === "rank" && !byDate)
    where.push(`(j.rank, j.id) < (${param(after.rank)}::float8::real, ${param(after.id)}::uuid)`)
  if (after?.sort === "date" && byDate)
    where.push(
      `(j.posted_at, j.id) < (${param(after.postedAt)}::timestamptz, ${param(after.id)}::uuid)`,
    )

  const rows = await selectRows(
    `${where.join(" and ")} order by ${byDate ? "j.posted_at desc" : "j.rank desc"}, j.id desc
     limit ${param(limit)}`,
    values,
  )
  const last = rows.at(-1)
  const next: JobCursor | null =
    rows.length < limit || !last
      ? null
      : byDate
        ? { sort: "date", postedAt: last.postedKey, id: last.shown.jobId }
        : { sort: "rank", rank: last.shown.rank, id: last.shown.jobId }
  return { rows: rows.map((row) => row.shown), next }
}

/** One job as the Jobs list shows it, wherever it is shelved, or null when there is no job with that id. */
export async function jobRow(jobId: string): Promise<JobListRow | null> {
  const [row] = await selectRows("j.id = $2", [await ageLimitDays(), jobId])
  return row?.shown ?? null
}

/**
 * Jobs as the list shows them, with the time each was posted as Postgres writes it, for a date cursor. `rest` is
 * what follows `where`, and `$1` in it is the age limit.
 */
async function selectRows(rest: string, values: unknown[]) {
  const rows = await query<{
    id: string
    title: string
    company: string
    location: string
    url: string
    source: string
    system: string | null
    board: string | null
    rank: number
    note: string | null
    proof: Status[] | null
    stage: Stage | null
    searches: string[]
    posted_at: Date
    posted_key: string
    first_seen_at: Date
    shelf: Shelf
    closed: boolean
    pinned: boolean
  }>(
    `select j.id, j.title, j.company, coalesce(j.location, '') as location, j.url, j.source,
            b.system, b.name as board, j.rank::float8 as rank, j.note, ${proofOf} as proof, a.stage,
            coalesce((select array_agg(s.name order by m.created_at) from matches m
                      join searches s on s.id = m.search_id where m.job_id = j.id), '{}') as searches,
            j.posted_at, j.posted_at::text as posted_key, j.first_seen_at, ${shelfOf("$1")} as shelf,
            j.closed_at is not null as closed, j.pinned_at is not null as pinned
     from jobs j
     left join applications a on a.job_id = j.id
     left join boards b on j.source = 'companies'
       and b.system = split_part(j.external_id, ':', 1) and b.system <> 'site'
       and b.slug = split_part(j.external_id, ':', 2)
     where ${rest}`,
    values,
  )
  return rows.map((row) => ({
    postedKey: row.posted_key,
    shown: {
      jobId: row.id,
      title: row.title,
      company: row.company,
      location: row.location,
      url: row.url,
      sourceLabel: sourceLabel(row),
      rank: row.rank,
      note: row.note,
      proof: row.proof,
      stage: row.stage,
      searches: row.searches,
      postedAt: row.posted_at.toISOString(),
      firstSeenAt: row.first_seen_at.toISOString(),
      shelf: row.shelf,
      closed: row.closed,
      pinned: row.pinned,
    } satisfies JobListRow,
  }))
}

/**
 * What the Source filter offers: each feed that has found a job, "Added by you" when the user has added one, and
 * each company board with jobs, by the value the filter takes and the label it shows.
 */
export async function sourceOptions(): Promise<{ value: string; label: string }[]> {
  const rows = await query<{
    source: string
    system: string | null
    slug: string | null
    name: string | null
  }>(
    `select distinct on (source, system, slug) j.source, k.system, k.slug, coalesce(b.name, j.company) as name
     from jobs j
     cross join lateral (
       select case when j.source = 'companies' then split_part(j.external_id, ':', 1) end as system,
              case when j.source <> 'companies' then null
                   when j.external_id like 'site:%' then substring(j.external_id from '^site:(.*):https?://')
                   else split_part(j.external_id, ':', 2) end as slug
     ) k
     left join boards b on b.system = k.system and b.slug = k.slug
     order by source, system, slug`,
  )
  return rows
    .map((row) => ({
      value: row.system ? `board:${row.system}:${row.slug}` : row.source,
      label: sourceLabel({
        source: row.source,
        company: row.name ?? "",
        system: row.system,
        board: row.name,
      }),
    }))
    .sort((one, other) => one.label.localeCompare(other.label))
}
