import "server-only"

import type { ChangeSummary, Chunk } from "@/lib/domain"
import { checkConflicts } from "@/lib/knowledge/conflicts"
import { contentHash, embedFacts } from "@/lib/knowledge/embedding"
import {
  applyChanges,
  emptySummary,
  type FactChange,
} from "@/lib/knowledge/facts"
import { step, unlessCancelled } from "@/lib/knowledge/progress"
import { store } from "@/lib/store"

/** Two facts this close are one fact said twice. Same-template facts (two past applications) sit near 0.9. */
const DUPLICATE_SIMILARITY = 0.97

/** Adds facts unless a near-identical one is already known; a duplicate only passes on a weaker status. */
export async function addFacts(
  drafts: Chunk[],
  source: string,
  reason: string
): Promise<ChangeSummary> {
  const unique = [...new Map(drafts.map((d) => [d.id, d])).values()]
  if (!unique.length) return emptySummary()
  step("embed", `Embedding ${unique.length} facts`)
  const vectors = await embedFacts(unique)
  const known = await store.facts(unique.map((d) => d.id))
  const changes: FactChange[] = []
  let duplicates = 0
  for (const [i, draft] of unique.entries()) {
    // A draft whose id is already an active fact is a new version of that fact, never a silent replacement.
    const current = known.get(draft.id)
    if (current && current.status !== "retired") {
      if (current.contentHash === contentHash(draft)) duplicates++
      else
        changes.push({
          op: "upsert",
          fact: {
            ...current,
            text: draft.text,
            status: draft.status,
            note: draft.note,
            source: draft.source,
          },
          vector: vectors[i],
        })
      continue
    }
    const [nearest] = await store.nearest(vectors[i], 1, [draft.id])
    const duplicate =
      nearest &&
      nearest.similarity >= DUPLICATE_SIMILARITY &&
      nearest.chunk.kind === draft.kind
    if (!duplicate) {
      changes.push({ op: "upsert", fact: draft, vector: vectors[i] })
    } else if (
      draft.status !== "confirmed" &&
      nearest.chunk.status === "confirmed"
    ) {
      changes.push({
        op: "upsert",
        fact: { ...nearest.chunk, status: draft.status, note: draft.note },
      })
    } else duplicates++
  }
  unlessCancelled()
  step("facts", `Saving ${changes.length} new or changed facts`)
  const summary = await applyChanges(changes, source, reason)
  summary.unchanged += duplicates
  step("conflicts", "Checking new facts against older ones")
  summary.conflicts = await checkConflicts(summary.added, source)
  return summary
}
