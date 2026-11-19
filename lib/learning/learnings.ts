import { query } from "@/lib/db/client"

export type Learning = {
  id: string
  statement: string
  direction: "avoid" | "prefer"
  terms: string[]
  state: "proposed" | "approved" | "declined"
  enabled: boolean
  reason: string | null
}

const columns = `l.id, l.statement, l.direction, l.terms, l.state, l.enabled, f.reason`
const joined = `learnings l left join feedback f on f.id = l.feedback_id`

export async function listLearnings(): Promise<Learning[]> {
  return query<Learning>(`select ${columns} from ${joined} order by l.created_at desc, l.id`)
}

export async function activeLearnings(): Promise<Learning[]> {
  return query<Learning>(
    `select ${columns} from ${joined} where l.state = 'approved' and l.enabled order by l.created_at, l.id`,
  )
}

export async function proposeLearning(
  proposal: Pick<Learning, "statement" | "direction" | "terms">,
  feedbackId: string | null,
) {
  const [row] = await query<{ id: string }>(
    `insert into learnings (feedback_id, statement, direction, terms) values ($1, $2, $3, $4)
     returning id`,
    [feedbackId, proposal.statement, proposal.direction, proposal.terms],
  )
  return row.id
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
  await query("delete from learnings where id = $1", [id])
}
