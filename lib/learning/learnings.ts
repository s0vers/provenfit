import { query } from "@/lib/db/client"

export type Learning = {
  id: string
  kind: "job" | "retrieval"
  statement: string
  direction: "avoid" | "prefer"
  terms: string[]
  factIds: string[]
  facts: string[]
  state: "proposed" | "approved" | "declined"
  enabled: boolean
  reason: string | null
}

const columns = `l.id, l.kind, l.statement, l.direction, l.terms, l.fact_ids::text[] as "factIds",
  array(select c.text from unnest(l.fact_ids) with ordinality one(id, at)
        join chunks c on c.id = one.id order by one.at) as facts,
  l.state, l.enabled, f.reason`
const joined = `learnings l left join feedback f on f.id = l.feedback_id`

export async function listLearnings(): Promise<Learning[]> {
  return query<Learning>(`select ${columns} from ${joined} order by l.created_at desc, l.id`)
}

export async function activeLearnings(): Promise<Learning[]> {
  return query<Learning>(
    `select ${columns} from ${joined}
     where l.kind = 'job' and l.state = 'approved' and l.enabled order by l.created_at, l.id`,
  )
}

export type Boosting = { id: string; terms: string[]; factIds: string[] }

export async function activeBoosts(): Promise<Boosting[]> {
  return query<Boosting>(
    `select id, terms, fact_ids::text[] as "factIds" from learnings
     where kind = 'retrieval' and state = 'approved' and enabled
     order by support desc, created_at, id`,
  )
}

type Proposal = Pick<Learning, "statement" | "direction" | "terms"> &
  Partial<Pick<Learning, "kind" | "factIds">> & { support?: number }

export async function proposeLearning(proposal: Proposal, feedbackId: string | null) {
  const [row] = await query<{ id: string }>(
    `insert into learnings (feedback_id, statement, direction, terms, kind, fact_ids, support)
     values ($1, $2, $3, $4, $5, $6, $7)
     on conflict do nothing
     returning id`,
    [
      feedbackId,
      proposal.statement,
      proposal.direction,
      proposal.terms,
      proposal.kind ?? "job",
      proposal.factIds ?? [],
      proposal.support ?? 0,
    ],
  )
  return row?.id ?? null
}

export async function decideLearning(id: string, approve: boolean) {
  await query(
    `update learnings set state = $2, decided_at = now() where id = $1 and state = 'proposed'`,
    [id, approve ? "approved" : "declined"],
  )
}

export async function setLearningEnabled(id: string, enabled: boolean) {
  await query("update learnings set enabled = $2 where id = $1", [id, enabled])
}

export async function editLearning(id: string, statement: string, terms: string[]) {
  await query("update learnings set statement = $2, terms = $3 where id = $1", [
    id,
    statement,
    terms,
  ])
}

export async function deleteLearning(id: string) {
  await query(
    `with gone as (delete from learnings where id = $1 returning kind, fact_ids)
     update retrievals r
     set used = array(select one from unnest(r.used) one where one <> all(gone.fact_ids)),
         later = array(select one from unnest(r.later) one where one <> all(gone.fact_ids))
     from gone
     where gone.kind = 'retrieval' and (r.used && gone.fact_ids or r.later && gone.fact_ids)`,
    [id],
  )
}
