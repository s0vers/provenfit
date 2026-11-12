import "server-only"

import type { ChangeSummary, Preferences } from "@/lib/domain"
import { applyChanges, type FactChange } from "@/lib/knowledge/facts"
import { UserFacing } from "@/lib/knowledge/user-facing"
import { currentKnowledgeBase } from "@/lib/knowledge/view"
import { preferenceChunks } from "@/lib/rag/chunk"
import { store } from "@/lib/store"

/** Saving the preferences form rewrites only the facts the form owns. */
export async function savePreferences(
  preferences: Preferences
): Promise<ChangeSummary> {
  const kb = await currentKnowledgeBase()
  if (!kb) throw new UserFacing("Add a resume first.", 400)
  const drafts = preferenceChunks(preferences, kb.profile.name)
  const wanted = new Set(drafts.map((d) => d.id))
  const owned = kb.chunks.filter(
    (c) =>
      c.source === "preferences" &&
      (c.kind === "about" || c.kind === "preferences")
  )
  const summary = await applyChanges(
    [
      ...drafts.map((fact): FactChange => ({ op: "upsert", fact })),
      ...owned
        .filter((c) => !wanted.has(c.id))
        .map((c): FactChange => ({ op: "retire", id: c.id })),
    ],
    "preferences",
    "Preferences saved"
  )
  await store.saveProfile({ ...kb, preferences })
  return summary
}
