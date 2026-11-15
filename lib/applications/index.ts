import { query } from "@/lib/db/client"
import type { Status } from "@/lib/jobs/requirement"

import { responded, sent, type Stage } from "./stages"
import {
  documentKinds,
  writtenDocument,
  type DocumentKind,
  type RemovedLine,
  type WrittenDocument,
} from "./document"

/**
 * Stores a written document on a job's application, making the application if this is its first document.
 * Writing moves a reviewed application on to written, and never moves a later stage back.
 */
export async function saveDocument(
  jobId: string,
  kind: DocumentKind,
  document: WrittenDocument,
  removed: RemovedLine[],
  fit: { trimmed: string[]; pages: number } = { trimmed: [], pages: 1 },
) {
  // The kind is one of three fixed names, so it is safe to place in the statement as a column.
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
}

/** What the claim check and the fit to one page left out of a document, and the pages it runs to. */
type Fit = { removed: RemovedLine[]; trimmed: string[]; pages: number }

/** The stored document of one kind for a job, or null when none has been written. */
export async function findDocument(
  jobId: string,
  kind: DocumentKind,
): Promise<WrittenDocument | null> {
  const [row] = await query<{ document: unknown }>(
    `select ${kind} as document from applications where job_id = $1`,
    [jobId],
  )
  return row?.document ? writtenDocument.parse(row.document) : null
}

/**
 * A stored document with the lines its claim check removed, when it is still good: written since the facts it
 * cites last changed. Writing is paid for, so a document that is current is shown again, not written again.
 */
export async function currentDocument(
  jobId: string,
  kind: DocumentKind,
): Promise<{
  document: WrittenDocument
  removed: RemovedLine[]
  trimmed: string[]
  pages: number
} | null> {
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

/** Stores the ATS result for one of an application's documents beside the others. */
export async function saveAtsResult(jobId: string, kind: DocumentKind, result: unknown) {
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
  /** Which documents have been written for it. */
  written: DocumentKind[]
  /** One status per requirement when the posting was reviewed, else null. */
  proof: Status[] | null
  hasPrep: boolean
  /** A fact one of its documents cites was changed or removed since it was written. */
  stale: boolean
}

/** Moves a job's application to a stage, making the application if the user is tracking a job they have not written for. */
export async function setStage(jobId: string, stage: Stage) {
  await query(
    `insert into applications (job_id, stage) values ($1, $2)
     on conflict (job_id) do update set stage = excluded.stage, updated_at = now()`,
    [jobId, stage],
  )
}

/** Every application, most recently changed first. */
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

/**
 * Of the applications the user sent, how many the employer took further. Null until one has been sent, since a
 * rate of nothing means nothing.
 */
export async function responseRate(): Promise<{ responded: number; sent: number } | null> {
  const [row] = await query<{ sent: number; responded: number }>(
    `select count(*) filter (where stage = any($1))::int as sent,
            count(*) filter (where stage = any($2))::int as responded
     from applications`,
    [sent, responded],
  )
  return row.sent ? row : null
}

/** Stores interview prep on a job's application. Returns false when the job has no application yet. */
export async function savePrep(jobId: string, prep: unknown) {
  const rows = await query(
    "update applications set interview_prep = $2, updated_at = now() where job_id = $1 returning id",
    [jobId, JSON.stringify(prep)],
  )
  return rows.length > 0
}
