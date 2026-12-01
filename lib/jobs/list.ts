import { z } from "zod"

import { stages, type Stage } from "@/lib/applications/stages"
import { query } from "@/lib/db/client"
import { getSetting, setSetting } from "@/lib/settings"

import { systemApis, type System } from "./boards/systems"
import { canApplyOf, isOwner, ownerOf } from "./group"
import type { Status } from "./requirement"
import { sourceNames, type SourceId } from "./sources"

export const shelves = ["listed", "older", "closed", "elsewhere", "unfit"] as const
export type Shelf = (typeof shelves)[number]

const ageLimitWhenUnset = 21

export async function ageLimitDays() {
  return (await getSetting("jobAgeLimitDays")) ?? ageLimitWhenUnset
}

export async function jobsSeenAt() {
  return getSetting("jobsSeenAt")
}

export async function markJobsSeen(loadedAt: string) {
  const at = Math.min(Date.parse(loadedAt), Date.now())
  const before = await jobsSeenAt()
  if (!before || at > Date.parse(before)) await setSetting("jobsSeenAt", new Date(at).toISOString())
}

export const shelfOf = (age: string) => `case
  when exists (select 1 from feedback f
               where f.subject_kind = 'job' and f.subject_id = j.id and f.verdict = 'unfit') then 'unfit'
  when j.pinned_at is not null or a.stage <> 'rejected' then 'listed'
  when j.closed_at is not null then 'closed'
  when ${canApplyOf("j")} = 'cannot' then 'elsewhere'
  when j.first_seen_at < now() - make_interval(days => ${age}) then 'older'
  else 'listed' end`

export const jobFilters = z.object({
  shelf: z.enum(shelves).default("listed"),
  searchId: z.uuid().optional(),
  stage: z.enum([...stages, "none"]).optional(),
  proof: z.enum(["all_proven", "some_open", "not_reviewed"]).optional(),
  source: z.string().min(1).max(300).optional(),
  remote: z.boolean().optional(),
  salaryStated: z.boolean().optional(),
  postedWithinDays: z.union([z.literal(7), z.literal(14), z.literal(30)]).optional(),
  sort: z.enum(["rank", "date"]).default("rank"),
})
export type JobFilters = z.infer<typeof jobFilters>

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
  added: boolean
  addedAt: string | null
  alsoOn: Credit[]
  canApply: "can" | "cannot" | "unclear" | null
  applyReason: string | null
}

export type Credit = { label: string; url: string }

export const startsWith = (prefix: string) => `${prefix.replace(/[\\%_]/g, "\\$&")}%`

export const sourceLabel = (row: {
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

type Member = {
  source: string
  company: string
  system: string | null
  board: string | null
  url: string
}

export const membersOf = (alias: string) => `coalesce((
  select json_agg(json_build_object('source', m.source, 'company', m.company, 'system', mb.system,
                                    'board', mb.name, 'url', m.url) order by m.first_seen_at, m.id)
  from jobs m
  left join boards mb on m.source = 'companies'
    and mb.system = split_part(m.external_id, ':', 1) and mb.system <> 'site'
    and mb.slug = split_part(m.external_id, ':', 2)
  where m.group_key = ${alias}.group_key and m.id <> ${alias}.id), '[]')`

export const creditsOf = (members: Member[], shown: string): Credit[] => {
  const credits = new Map<string, string>()
  for (const member of members) {
    const label = sourceLabel(member)
    if (label !== shown && !credits.has(label)) credits.set(label, member.url)
  }
  return [...credits].map(([label, url]) => ({ label, url }))
}

const proofOf = `(select array_agg(one->>'status' order by position)
  from jsonb_array_elements(j.review->'requirements') with ordinality as each(one, position))`

export async function listJobs(
  filters: JobFilters,
  after: JobCursor | null,
  limit: number,
): Promise<{ rows: JobListRow[]; next: JobCursor | null }> {
  const values: unknown[] = [await ageLimitDays(), filters.shelf]
  const param = (value: unknown) => `$${values.push(value)}`
  const where = [`${shelfOf("$1")} = $2`, isOwner("j")]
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
  const fromSource = (matched: string) =>
    `exists (select 1 from jobs g where (g.id = j.id or g.group_key = j.group_key) and ${matched})`
  if (filters.source?.startsWith("board:"))
    where.push(
      fromSource(
        `g.source = 'companies' and g.external_id like ${param(startsWith(`${filters.source.slice(6)}:`))}`,
      ),
    )
  else if (filters.source) where.push(fromSource(`g.source = ${param(filters.source)}`))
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

export async function jobRow(jobId: string): Promise<JobListRow | null> {
  const owner = await ownerOf(jobId)
  if (!owner) return null
  const [row] = await selectRows("j.id = $2", [await ageLimitDays(), owner])
  return row?.shown ?? null
}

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
    added_at: Date | null
    members: Member[]
    can_apply: JobListRow["canApply"]
    apply_reason: string | null
  }>(
    `select j.id, j.title, j.company, coalesce(j.location, '') as location, j.url, j.source,
            b.system, b.name as board, j.rank::float8 as rank, j.note, ${proofOf} as proof, a.stage,
            coalesce((select array_agg(s.name order by m.created_at) from matches m
                      join searches s on s.id = m.search_id where m.job_id = j.id), '{}') as searches,
            j.posted_at, j.posted_at::text as posted_key, j.first_seen_at, ${shelfOf("$1")} as shelf,
            j.closed_at is not null as closed, j.pinned_at is not null as pinned, j.added_at,
            ${membersOf("j")} as members, ${canApplyOf("j")} as can_apply,
            case when ${canApplyOf("j")} = 'cannot' then j.apply_reason end as apply_reason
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
      added: row.added_at !== null,
      addedAt: row.added_at?.toISOString() ?? null,
      alsoOn: creditsOf(row.members, sourceLabel(row)),
      canApply: row.can_apply,
      applyReason: row.apply_reason,
    } satisfies JobListRow,
  }))
}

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
