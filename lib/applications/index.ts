import { query } from "@/lib/db/client"
import { ownerOf } from "@/lib/jobs/group"
import { rankJobs } from "@/lib/jobs/matches"
import type { Status } from "@/lib/jobs/requirement"

import { responded, sent, type Stage } from "./stages"
import {
  documentKinds,
  writtenDocument,
  type DocumentKind,
  type RemovedLine,
  type WrittenDocument,
} from "./document"

export async function saveDocument(
  given: string,
  kind: DocumentKind,
  document: WrittenDocument,
  removed: RemovedLine[],
  fit: { trimmed: string[]; pages: number } = { trimmed: [], pages: 1 },
) {
  const jobId = await ownerOf(given)
  await query(
    `insert into applications (job_id, stage, ${kind}, claim_check)
     values ($1, 'written', $2, jsonb_build_object($3::text, $4::jsonb))
     on conflict (job_id) do update set
       ${kind} = excluded.${kind},
       claim_check = coalesce(applications.claim_check, '{}'::jsonb) || excluded.claim_check,
       stage = case when applications.stage = 'reviewed' then 'written' else applications.stage end,
       stale = false,
       updated_at = now()`,
    [jobId, JSON.stringify(document), kind, JSON.stringify({ removed, ...fit })],
  )
  if (jobId) await rankJobs([jobId])
}

type Fit = { removed: RemovedLine[]; trimmed: string[]; pages: number }

export async function findDocument(
  given: string,
  kind: DocumentKind,
): Promise<WrittenDocument | null> {
  const jobId = await ownerOf(given)
  const [row] = await query<{ document: unknown }>(
    `select ${kind} as document from applications where job_id = $1`,
    [jobId],
  )
  return row?.document ? writtenDocument.parse(row.document) : null
}

export async function currentDocument(
  given: string,
  kind: DocumentKind,
): Promise<{
  document: WrittenDocument
  removed: RemovedLine[]
  trimmed: string[]
  pages: number
} | null> {
  const jobId = await ownerOf(given)
  const [row] = await query<{ document: unknown; check: Partial<Fit> | null }>(
    `select ${kind} as document, claim_check->$2 as check
     from applications where job_id = $1 and not stale`,
    [jobId, kind],
  )
  if (!row?.document) return null
  return {
    document: writtenDocument.parse(row.document),
    removed: row.check?.removed ?? [],
    trimmed: row.check?.trimmed ?? [],
    pages: row.check?.pages ?? 1,
  }
}

export async function saveAtsResult(given: string, kind: DocumentKind, result: unknown) {
  const jobId = await ownerOf(given)
  await query(
    `update applications set
       ats_result = coalesce(ats_result, '{}'::jsonb) || jsonb_build_object($2::text, $3::jsonb),
       updated_at = now()
     where job_id = $1`,
    [jobId, kind, JSON.stringify(result)],
  )
}

export type Application = {
  jobId: string
  title: string
  company: string
  url: string
  stage: Stage
  written: DocumentKind[]
  proof: Status[] | null
  hasPrep: boolean
  stale: boolean
}

export async function setStage(given: string, stage: Stage) {
  const jobId = await ownerOf(given)
  await query(
    `insert into applications (job_id, stage) values ($1, $2)
     on conflict (job_id) do update set stage = excluded.stage, updated_at = now()`,
    [jobId, stage],
  )
  if (jobId) await rankJobs([jobId])
}

export async function listApplications(): Promise<Application[]> {
  const rows = await query<{
    job_id: string
    title: string
    company: string
    url: string
    stage: Stage
    resume: boolean
    cv: boolean
    cover_letter: boolean
    proof: Status[] | null
    has_prep: boolean
    stale: boolean
  }>(
    `select j.id as job_id, j.title, j.company, j.url, a.stage,
            a.resume is not null as resume, a.cv is not null as cv,
            a.cover_letter is not null as cover_letter, a.interview_prep is not null as has_prep,
            a.stale,
            (select array_agg(one->>'status' order by position)
               from jsonb_array_elements(j.review->'requirements') with ordinality as each(one, position)) as proof
     from applications a
     join jobs j on j.id = a.job_id
     order by a.updated_at desc, a.id`,
  )
  return rows.map(({ job_id, has_prep, resume, cv, cover_letter, ...application }) => ({
    jobId: job_id,
    hasPrep: has_prep,
    written: documentKinds.filter((kind) => ({ resume, cv, cover_letter })[kind]),
    ...application,
  }))
}

export async function responseRate(): Promise<{ responded: number; sent: number } | null> {
  const [row] = await query<{ sent: number; responded: number }>(
    `select count(*) filter (where reached && $1)::int as sent,
            count(*) filter (where reached && $2)::int as responded
     from (select array_agg(stage) as reached from stage_changes group by application_id) history`,
    [sent, responded],
  )
  return row.sent ? row : null
}

export async function savePrep(given: string, prep: unknown) {
  const jobId = await ownerOf(given)
  const rows = await query(
    "update applications set interview_prep = $2, updated_at = now() where job_id = $1 returning id",
    [jobId, JSON.stringify(prep)],
  )
  return rows.length > 0
}
