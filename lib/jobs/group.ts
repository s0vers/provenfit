import type { PoolClient } from "pg"

import { pool, query } from "@/lib/db/client"

const sameText = 0.9
const shingleWords = 5
const groupLock = 75860093

const plain = (text: string) => text.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")

const companySuffixes = /\b(inc|llc|ltd|gmbh|corp|co|limited|plc|ag|sa|bv)\b/g
const genderMarks =
  /[([]\s*(?:[mwfdxh]\s*\/\s*)+[mwfdxh]\s*[)\]]|[([]\s*(?:gn|all genders)\s*[)\]]/g
const placeWords = /\b(remote|hybrid|anywhere|worldwide|job|hub|office|within|the|only)\b/g
const countries: Record<string, string> = {
  usa: "united states",
  us: "united states",
  "united states of america": "united states",
  uk: "united kingdom",
  "great britain": "united kingdom",
  deutschland: "germany",
  nederland: "netherlands",
}

const companyOf = (company: string) =>
  plain(company)
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(companySuffixes, " ")
    .replace(/\s+/g, "")

const titleOf = (title: string) =>
  plain(title)
    .replace(genderMarks, " ")
    .replace(/[^a-z0-9+#]+/g, " ")
    .split(" ")
    .filter((word) => word && word !== "remote")
    .join(" ")

const placeOf = (location: string) => {
  const first = plain(location)
    .split(/[,;/|()]+| - | or /)
    .map((part) =>
      part
        .replace(placeWords, " ")
        .replace(/[^a-z ]/g, " ")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .find(Boolean)
  return first ? (countries[first] ?? first) : ""
}

export const roleOf = (job: { company: string; title: string; location: string }) =>
  [companyOf(job.company), titleOf(job.title), placeOf(job.location)].join("\n")

const shingles = (text: string) => {
  const words = plain(text)
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean)
  const found = new Set<string>()
  for (let start = 0; start + shingleWords <= words.length; start++)
    found.add(words.slice(start, start + shingleWords).join(" "))
  return found
}

const overlapOf = (one: Set<string>, other: Set<string>) => {
  if (!one.size || !other.size) return 0
  const [shorter, longer] = one.size <= other.size ? [one, other] : [other, one]
  let shared = 0
  for (const shingle of shorter) if (longer.has(shingle)) shared++
  return shared / shorter.size
}

export const textOverlap = (one: string, other: string) => overlapOf(shingles(one), shingles(other))

const ownerFirst = (alias: string) =>
  `${alias}.closed_at is not null, ${alias}.first_seen_at, ${alias}.id`

export const isOwner = (alias: string) => `(${alias}.group_key is null or not exists (
  select 1 from jobs o where o.group_key = ${alias}.group_key
    and (${ownerFirst("o")}) < (${ownerFirst(alias)})))`

export const canApplyOf = (alias: string) => `(select case
    when bool_or(g.apply_kept or g.can_apply = 'can') then 'can'
    when bool_or(g.can_apply = 'unclear') then 'unclear'
    when bool_or(g.can_apply = 'cannot') then 'cannot' end
  from jobs g where g.id = ${alias}.id or g.group_key = ${alias}.group_key)`

export async function ownersOf(jobIds: string[]): Promise<Map<string, string>> {
  if (!jobIds.length) return new Map()
  const rows = await query<{ id: string; owner: string }>(
    `select j.id, coalesce((select o.id from jobs o where o.group_key = j.group_key
                            order by ${ownerFirst("o")} limit 1), j.id) as owner
     from jobs j where j.id = any($1::uuid[])`,
    [jobIds],
  )
  return new Map(rows.map((row) => [row.id, row.owner]))
}

export async function ownerOf(jobId: string): Promise<string | null> {
  return (await ownersOf([jobId])).get(jobId) ?? null
}

type Group = { key: string; founder: Set<string>; applied: boolean }

const ordinalOf = (key: string) => Number(key.slice(key.lastIndexOf("\n") + 1))

export async function groupJobs(): Promise<string[]> {
  const client = await pool.connect()
  try {
    await client.query("select pg_advisory_lock($1)", [groupLock])
    const { rows: stored } = await client.query<{
      id: string
      title: string
      company: string
      location: string
      description: string
      applied: boolean
    }>(
      `select j.id, j.title, j.company, coalesce(j.location, '') as location,
              coalesce(j.posting->>'description', '') as description,
              exists (select 1 from applications a where a.job_id = j.id) as applied
       from jobs j where j.group_key is null order by j.first_seen_at, j.id`,
    )
    if (!stored.length) return []
    const ungrouped = stored.map((job) => ({ ...job, role: roleOf(job) }))

    const roles = [...new Set(ungrouped.map((job) => job.role))]
    const { rows: existing } = await client.query<{
      group_key: string
      description: string
      applied: boolean
    }>(
      `select distinct on (j.group_key) j.group_key,
              coalesce(j.posting->>'description', '') as description,
              exists (select 1 from applications a join jobs m on m.id = a.job_id
                      where m.group_key = j.group_key) as applied
       from jobs j
       where j.group_key is not null and regexp_replace(j.group_key, '\\n[0-9]+$', '') = any($1)
       order by j.group_key, j.embedding is null, j.first_seen_at, j.id`,
      [roles],
    )
    const groups = new Map<string, Group[]>()
    const add = (role: string, group: Group) =>
      groups.set(role, [...(groups.get(role) ?? []), group])
    for (const row of existing)
      add(row.group_key.slice(0, row.group_key.lastIndexOf("\n")), {
        key: row.group_key,
        founder: shingles(row.description),
        applied: row.applied,
      })
    for (const list of groups.values()) list.sort((a, b) => ordinalOf(a.key) - ordinalOf(b.key))

    const keys = new Map<string, string>()
    const joined = new Set<string>()
    for (const job of ungrouped) {
      const text = shingles(job.description)
      const list = groups.get(job.role) ?? []
      const match = list.find(
        (group) => !(group.applied && job.applied) && overlapOf(group.founder, text) >= sameText,
      )
      if (match) {
        match.applied ||= job.applied
        keys.set(job.id, match.key)
        joined.add(match.key)
        continue
      }
      const key = `${job.role}\n${list.reduce((top, group) => Math.max(top, ordinalOf(group.key)), 0) + 1}`
      add(job.role, { key, founder: text, applied: job.applied })
      keys.set(job.id, key)
    }
    await client.query(
      `update jobs set group_key = v.key from unnest($1::uuid[], $2::text[]) as v(id, key)
       where jobs.id = v.id`,
      [[...keys.keys()], [...keys.values()]],
    )
    const owners: string[] = []
    for (const key of joined) owners.push(await settleWith(client, key))
    return owners
  } finally {
    await client.query("select pg_advisory_unlock($1)", [groupLock]).catch(() => {})
    client.release()
  }
}

async function settleWith(client: PoolClient, key: string): Promise<string> {
  await client.query("begin")
  try {
    const { rows: members } = await client.query<{ id: string }>(
      `select id from jobs where group_key = $1 order by ${ownerFirst("jobs")} for update`,
      [key],
    )
    const [owner, ...others] = members.map((member) => member.id)
    if (others.length) await moveToOwner(client, owner, others)
    await client.query("commit")
    return owner
  } catch (error) {
    await client.query("rollback")
    throw error
  }
}

async function moveToOwner(client: PoolClient, owner: string, others: string[]) {
  const all = [owner, ...others]
  await client.query(
    `with best as (
       select review, reviewed_at, review_stale from jobs
       where id = any($2::uuid[]) and review is not null
       order by review_stale, reviewed_at desc nulls last, id = $1 desc, id limit 1
     )
     update jobs set review = best.review, reviewed_at = best.reviewed_at, review_stale = best.review_stale
     from best where jobs.id = $1 and jobs.review is distinct from best.review`,
    [owner, all],
  )
  await client.query(
    `update jobs set review = null, reviewed_at = null, review_stale = false
     where id = any($1::uuid[]) and review is not null`,
    [others],
  )

  await client.query(
    `update jobs set pinned_at = (select min(pinned_at) from jobs where id = any($2::uuid[]))
     where id = $1 and pinned_at is distinct from (select min(pinned_at) from jobs where id = any($2::uuid[]))`,
    [owner, all],
  )
  await client.query(
    "update jobs set pinned_at = null where id = any($1::uuid[]) and pinned_at is not null",
    [others],
  )
  await client.query(
    `update jobs set added_at = (select max(added_at) from jobs where id = any($2::uuid[]))
     where id = $1 and added_at is distinct from (select max(added_at) from jobs where id = any($2::uuid[]))`,
    [owner, all],
  )
  await client.query(
    "update jobs set added_at = null where id = any($1::uuid[]) and added_at is not null",
    [others],
  )
  await client.query(
    `update jobs set apply_kept = true
     where id = $1 and not apply_kept and exists (select 1 from jobs where id = any($2::uuid[]) and apply_kept)`,
    [owner, all],
  )
  await client.query(
    "update jobs set apply_kept = false where id = any($1::uuid[]) and apply_kept",
    [others],
  )

  const { rows: applications } = await client.query<{ job_id: string }>(
    "select job_id from applications where job_id = any($1::uuid[])",
    [all],
  )
  if (applications.length === 1 && applications[0].job_id !== owner)
    await client.query("update applications set job_id = $1 where job_id = $2", [
      owner,
      applications[0].job_id,
    ])

  const { rows: threads } = await client.query<{ id: string; subject_id: string }>(
    `select id, subject_id from threads where kind = 'job' and subject_id = any($2::uuid[])
     order by subject_id = $1 desc, created_at, id`,
    [owner, all],
  )
  const [kept, ...spare] = threads
  if (spare.length)
    await client.query(
      "update threads set kind = 'general', subject_id = null where id = any($1::uuid[])",
      [spare.map((thread) => thread.id)],
    )
  if (kept && kept.subject_id !== owner)
    await client.query("update threads set subject_id = $1 where id = $2", [owner, kept.id])

  const { rows: verdicts } = await client.query<{
    id: string
    verdict: string
    reason: string | null
    subject_id: string
  }>(
    `select id, verdict, reason, subject_id from feedback
     where subject_kind = 'job' and subject_id = any($1::uuid[])
     order by verdict, created_at desc, id`,
    [all],
  )
  for (const verdict of new Set(verdicts.map((one) => one.verdict))) {
    const [newest, ...older] = verdicts.filter((one) => one.verdict === verdict)
    const reason = newest.reason ?? older.find((one) => one.reason)?.reason ?? null
    const dropped = older.map((one) => one.id)
    if (dropped.length) {
      await client.query(
        "update learnings set feedback_id = $1 where feedback_id = any($2::uuid[])",
        [newest.id, dropped],
      )
      await client.query("delete from feedback where id = any($1::uuid[])", [dropped])
    }
    if (newest.subject_id !== owner || newest.reason !== reason)
      await client.query("update feedback set subject_id = $2, reason = $3 where id = $1", [
        newest.id,
        owner,
        reason,
      ])
  }

  await client.query(
    `insert into matches (search_id, job_id, created_at)
     select search_id, $1, min(created_at) from matches where job_id = any($2::uuid[])
     group by search_id
     on conflict (search_id, job_id) do update set created_at = least(matches.created_at, excluded.created_at)`,
    [owner, others],
  )
  await client.query("delete from matches where job_id = any($1::uuid[])", [others])
}

export async function settleGroupsOf(jobIds: string[]): Promise<string[]> {
  if (!jobIds.length) return []
  const rows = await query<{ group_key: string }>(
    `select distinct j.group_key from jobs j
     where j.id = any($1::uuid[]) and j.group_key is not null
       and exists (select 1 from jobs m where m.group_key = j.group_key and m.id <> j.id)`,
    [jobIds],
  )
  if (!rows.length) return []
  const client = await pool.connect()
  try {
    await client.query("select pg_advisory_lock($1)", [groupLock])
    const owners: string[] = []
    for (const row of rows) owners.push(await settleWith(client, row.group_key))
    return owners
  } finally {
    await client.query("select pg_advisory_unlock($1)", [groupLock]).catch(() => {})
    client.release()
  }
}
