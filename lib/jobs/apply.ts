import { query } from "@/lib/db/client"
import { getSetting, setSetting } from "@/lib/settings"
import type { WorkPlace } from "@/lib/settings/work-place"

import { eligibility } from "./eligibility"
import { ownerOf } from "./group"
import { rankJobs } from "./matches"

type Judged = { id: string; location: string; remote: boolean; description: string }

function offsetOf(timeZone: string | null) {
  if (!timeZone) return undefined
  const named = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "shortOffset" })
    .formatToParts(new Date())
    .find((part) => part.type === "timeZoneName")?.value
  const found = named?.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/)
  if (!found) return named === "GMT" ? 0 : undefined
  return (found[1] === "+" ? 1 : -1) * (Number(found[2]) + Number(found[3] ?? 0) / 60)
}

export async function judgeJobs(jobIds?: string[]) {
  const [place, timeZone] = await Promise.all([getSetting("workPlace"), getSetting("timeZone")])
  if (!place) return 0
  const offset = offsetOf(timeZone)
  const jobs = await query<Judged>(
    `select id, coalesce(location, '') as location, coalesce((posting->>'remote')::boolean, false) as remote,
            coalesce(posting->>'description', '') as description
     from jobs where ($1::uuid[] is null or id = any($1)) and embedding is not null`,
    [jobIds ?? null],
  )
  const judged = jobs.map((job) => ({ id: job.id, ...eligibility(job, place, offset) }))
  if (!judged.length) return 0
  const changed = await query(
    `update jobs j set can_apply = one.verdict, apply_reason = one.reason
     from jsonb_to_recordset($1::jsonb) as one(id uuid, verdict text, reason text)
     where j.id = one.id
       and (j.can_apply is distinct from one.verdict or j.apply_reason is distinct from one.reason)
     returning j.id`,
    [JSON.stringify(judged)],
  )
  return changed.length
}

export async function keepJob(jobId: string) {
  await query("update jobs set apply_kept = true where id = $1", [(await ownerOf(jobId)) ?? jobId])
}

export async function saveWorkPlace(place: WorkPlace) {
  await setSetting("workPlace", place)
  await judgeJobs()
  await rankJobs()
}
