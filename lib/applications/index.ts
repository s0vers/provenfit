import { query } from "@/lib/db/client"

import type { DocumentKind, RemovedLine, WrittenDocument } from "./document"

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
  // The kind is one of two fixed names, so it is safe to place in the statement as a column.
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
