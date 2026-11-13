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
 * Stores a written document on the application for a match, making the application if this is its first
 * document. Returns false when the posting is not in that search. Writing moves a reviewed application on to
 * written, and never moves a later stage back.
 */
export async function saveDocument(
  searchId: string,
  jobId: string,
  kind: DocumentKind,
  document: WrittenDocument,
  removed: RemovedLine[],
) {
  // The kind is one of three fixed names, so it is safe to place in the statement as a column.
  const rows = await query(
    `insert into applications (match_id, stage, ${kind}, claim_check)
     select id, 'written', $3, jsonb_build_object($4::text, $5::jsonb)
     from matches where search_id = $1 and job_id = $2
     on conflict (match_id) do update set
       ${kind} = excluded.${kind},
       claim_check = coalesce(applications.claim_check, '{}'::jsonb) || excluded.claim_check,
       stage = case when applications.stage = 'reviewed' then 'written' else applications.stage end,
       stale = false,
       updated_at = now()
     returning id`,
    [searchId, jobId, JSON.stringify(document), kind, JSON.stringify({ removed })],
  )
  return rows.length > 0
}

/** The stored document of one kind for a match, or null when none has been written. */
export async function findDocument(
  searchId: string,
  jobId: string,
  kind: DocumentKind,
): Promise<WrittenDocument | null> {
  const [row] = await query<{ document: unknown }>(
    `select a.${kind} as document from applications a join matches m on m.id = a.match_id
     where m.search_id = $1 and m.job_id = $2`,
    [searchId, jobId],
  )
  return row?.document ? writtenDocument.parse(row.document) : null
}

/**
 * A stored document with the lines its claim check removed, when it is still good: written since the facts it
 * cites last changed. Writing is paid for, so a document that is current is shown again, not written again.
 */
export async function currentDocument(
  searchId: string,
  jobId: string,
  kind: DocumentKind,
): Promise<{ document: WrittenDocument; removed: RemovedLine[] } | null> {
  const [row] = await query<{ document: unknown; removed: RemovedLine[] | null }>(
    `select a.${kind} as document, a.claim_check->$3->'removed' as removed
     from applications a join matches m on m.id = a.match_id
     where m.search_id = $1 and m.job_id = $2 and not a.stale`,
    [searchId, jobId, kind],
  )
  if (!row?.document) return null
  return { document: writtenDocument.parse(row.document), removed: row.removed ?? [] }
}

/** Stores the ATS result for one of an application's documents beside the others. */
export async function saveAtsResult(
  searchId: string,
  jobId: string,
  kind: DocumentKind,
  result: unknown,
) {
  await query(
    `update applications a set
       ats_result = coalesce(a.ats_result, '{}'::jsonb) || jsonb_build_object($3::text, $4::jsonb),
       updated_at = now()
     from matches m where m.id = a.match_id and m.search_id = $1 and m.job_id = $2`,
    [searchId, jobId, kind, JSON.stringify(result)],
  )
}

export type Application = {
  jobId: string
  search: string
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

/**
 * Moves the application for a match to a stage, making the application if the user is tracking a job they
 * have not written for. Returns false when the posting is not in that search.
 */
export async function setStage(searchId: string, jobId: string, stage: Stage) {
  const rows = await query(
    `insert into applications (match_id, stage)
     select id, $3 from matches where search_id = $1 and job_id = $2
     on conflict (match_id) do update set stage = excluded.stage, updated_at = now()
     returning id`,
    [searchId, jobId, stage],
  )
  return rows.length > 0
}

/** Every application, most recently changed first. */
export async function listApplications(): Promise<Application[]> {
  const rows = await query<{
    job_id: string
    search: string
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
    `select j.id as job_id, s.name as search, j.title, j.company, j.url, a.stage,
            a.resume is not null as resume, a.cv is not null as cv,
            a.cover_letter is not null as cover_letter, a.interview_prep is not null as has_prep,
            a.stale,
            (select array_agg(one->>'status' order by position)
               from jsonb_array_elements(j.review->'requirements') with ordinality as each(one, position)) as proof
     from applications a
     join matches m on m.id = a.match_id
     join jobs j on j.id = m.job_id
     join searches s on s.id = m.search_id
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

/** Stores interview prep on its application. Returns false when there is no application for that match. */
export async function savePrep(searchId: string, jobId: string, prep: unknown) {
  const rows = await query(
    `update applications a set interview_prep = $3, updated_at = now()
     from matches m where m.id = a.match_id and m.search_id = $1 and m.job_id = $2 returning a.id`,
    [searchId, jobId, JSON.stringify(prep)],
  )
  return rows.length > 0
}
