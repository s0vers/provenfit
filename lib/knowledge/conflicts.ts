import "server-only"

import { z } from "zod"

import type { ChangeSummary, Chunk } from "@/lib/domain"
import { applyChanges } from "@/lib/knowledge/facts"
import { generateJson } from "@/lib/llm"
import { store } from "@/lib/store"

const CONFLICT_NEIGHBORS = 4

const ConflictSchema = z.object({
  conflicts: z.array(
    z.object({
      newId: z.string(),
      existingId: z.string(),
      note: z
        .string()
        .describe(
          "One sentence naming both versions, such as 'Start date: Oct 2023 here, Oct 2024 in the resume.'"
        ),
    })
  ),
})

const CONFLICT_SYSTEM = `You keep one person's career knowledge base consistent. Each NEW fact is listed with the existing facts most similar to it.
Report only real contradictions: one thing stated two incompatible ways, such as different start dates for the same role, a different title at the same employer, or numbers that cannot both be true.
A fact that adds detail, repeats a fact, or covers a different role, project, or time is not a contradiction. When unsure, report nothing.`

type ConflictGroup = { fact: Chunk; neighbors: Chunk[] }

/** The model's half of the conflict check: which new facts contradict which listed neighbors. */
export async function findContradictions(groups: ConflictGroup[]) {
  const block = groups
    .map(
      (g) =>
        `<new id="${g.fact.id}">\n${g.fact.header}\n${g.fact.text}\n</new>\n${g.neighbors.map((n) => `<existing id="${n.id}">\n${n.header}\n${n.text}\n</existing>`).join("\n")}`
    )
    .join("\n\n")
  const { value } = await generateJson(ConflictSchema, {
    purpose: "find-conflicts",
    system: CONFLICT_SYSTEM,
    parts: [{ type: "text", text: block }],
  })
  const neighborIds = new Map(
    groups.map((g) => [g.fact.id, new Set(g.neighbors.map((n) => n.id))])
  )
  return value.conflicts.filter((c) =>
    neighborIds.get(c.newId)?.has(c.existingId)
  )
}

/**
 * Compares new and changed facts with their nearest older neighbors and marks an older fact a conflict
 * when the new one contradicts it. The newer fact stays confirmed; chat can resolve the conflict later.
 */
async function flagConflicts(
  ids: string[],
  source: string
): Promise<ChangeSummary["conflicts"]> {
  if (!ids.length) return []
  const facts = [...(await store.facts(ids)).values()]
  const groups = await Promise.all(
    facts.map(async (f) => ({
      fact: f,
      neighbors: (await store.nearest(f.vector, CONFLICT_NEIGHBORS, ids)).map(
        (n) => n.chunk
      ),
    }))
  )
  const listed = groups.filter((g) => g.neighbors.length)
  if (!listed.length) return []
  const found = await findContradictions(listed)
  const neighborsOf = new Map(
    listed.map((g) => [g.fact.id, new Map(g.neighbors.map((n) => [n.id, n]))])
  )
  await applyChanges(
    found.map((c) => ({
      op: "upsert",
      fact: {
        ...neighborsOf.get(c.newId)!.get(c.existingId)!,
        status: "conflict",
        note: c.note,
      },
    })),
    "system",
    `Contradicted by ${source}`
  )
  return found.map((c) => ({ id: c.existingId, with: c.newId, note: c.note }))
}

/** The conflict check after facts are saved. A failed check is only skipped, since the facts stand either way. */
export function checkConflicts(ids: string[], source: string) {
  return flagConflicts(ids, source).catch((error: Error) => {
    console.warn(`Conflict check skipped: ${error.message}`)
    return []
  })
}
