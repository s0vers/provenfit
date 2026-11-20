import { readFileSync } from "node:fs"
import path from "node:path"

import { z } from "zod"

import { query } from "@/lib/db/client"
import { statuses } from "@/lib/jobs/requirement"

export const dataDir = path.join(import.meta.dirname, "..", "..", ".retrieval")

const id = z.uuid()

export const script = z.object({
  id: z.string().regex(/^c\d{2}$/),
  covers: z.string(),
  turns: z.array(z.object({ user: z.string().min(1), agent: z.string().min(1) })).min(1),
})

export const requirementList = z.object({
  jobId: id,
  requirements: z
    .array(z.object({ text: z.string().min(1), must: z.boolean() }))
    .min(1)
    .max(8),
})

export const turnLabel = z.object({
  conversation: z.string(),
  turn: z.number().int().min(1),
  needsFacts: z.boolean(),
  factIds: z.array(id),
})

export const requirementLabel = z.object({
  jobId: id,
  requirement: z.number().int().min(1),
  text: z.string().min(1),
  expected: z.enum(statuses),
  factIds: z.array(id),
})

export const labels = z.object({
  turns: z.array(turnLabel),
  requirements: z.array(requirementLabel),
  twins: z.array(z.tuple([id, id])),
})

export const evalSet = z.object({
  scripts: z.array(script),
  requirementLists: z.array(requirementList),
})

export type Script = z.infer<typeof script>
export type Labels = z.infer<typeof labels>
export type EvalSet = z.infer<typeof evalSet>

const read = <S extends z.ZodType>(file: string, schema: S): z.infer<S> =>
  schema.parse(JSON.parse(readFileSync(path.join(dataDir, file), "utf8")))

export const readEvalSet = () => read("eval-set.json", evalSet)
export const readLabels = () => read("labels.json", labels)

export async function labelProblems(set: EvalSet, given: Labels): Promise<string[]> {
  const problems: string[] = []
  const facts = new Set(
    (await query<{ id: string }>("select id from chunks where retired_at is null")).map(
      (row) => row.id,
    ),
  )
  const cited = [
    ...given.turns.flatMap((one) => one.factIds),
    ...given.requirements.flatMap((one) => one.factIds),
    ...given.twins.flat(),
  ]
  for (const fact of new Set(cited)) if (!facts.has(fact)) problems.push(`no such fact ${fact}`)

  const turns = new Set(
    set.scripts.flatMap((one) => one.turns.map((_, at) => `${one.id}/${at + 1}`)),
  )
  const labelled = given.turns.map((one) => `${one.conversation}/${one.turn}`)
  for (const key of labelled) if (!turns.has(key)) problems.push(`no such turn ${key}`)
  for (const key of turns) if (!labelled.includes(key)) problems.push(`turn ${key} has no label`)
  if (new Set(labelled).size !== labelled.length) problems.push("a turn is labelled twice")
  for (const one of given.turns)
    if (one.needsFacts !== one.factIds.length > 0)
      problems.push(`turn ${one.conversation}/${one.turn}: needsFacts disagrees with its facts`)

  const asked = new Map<string, string>(
    set.requirementLists.flatMap((list) =>
      list.requirements.map((one, at) => [`${list.jobId}/${at + 1}`, one.text] as const),
    ),
  )
  const judged = given.requirements.map((one) => `${one.jobId}/${one.requirement}`)
  for (const one of given.requirements) {
    const key = `${one.jobId}/${one.requirement}`
    if (asked.get(key) !== one.text) problems.push(`requirement ${key} is not the listed text`)
    if (one.expected === "proven" && !one.factIds.length)
      problems.push(`requirement ${key} is proven by no fact`)
  }
  for (const key of asked.keys())
    if (!judged.includes(key)) problems.push(`requirement ${key} has no label`)
  if (new Set(judged).size !== judged.length) problems.push("a requirement is labelled twice")
  return problems
}

export function sameFact(given: Labels): (id: string) => string {
  const first = new Map(given.twins.flatMap(([a, b]) => [[a, a] as const, [b, a] as const]))
  return (fact) => first.get(fact) ?? fact
}
