import "server-only"

import { emptyPreferences, type ChangeSummary } from "@/lib/domain"
import { checkConflicts } from "@/lib/knowledge/conflicts"
import { contentHash } from "@/lib/knowledge/embedding"
import {
  applyChanges,
  emptySummary,
  type FactChange,
} from "@/lib/knowledge/facts"
import { mergeProfiles } from "@/lib/knowledge/profile-merge"
import { step, unlessCancelled } from "@/lib/knowledge/progress"
import { readOnce, type Upload } from "@/lib/knowledge/sources"
import { currentKnowledgeBase } from "@/lib/knowledge/view"
import { profileChunks } from "@/lib/rag/chunk"
import { extractProfile } from "@/lib/rag/ingest"
import { store } from "@/lib/store"

/**
 * Reads a resume and folds it into what is already known. Facts whose text is unchanged keep their vector,
 * status, and source; changed ones are updated with history; facts the resume does not mention are left alone.
 */
export async function ingestResume(
  file: Upload,
  fileName: string
): Promise<ChangeSummary> {
  step("read", `Reading ${fileName}`)
  const { value: incoming, cached } = await readOnce(
    "resume",
    file,
    fileName,
    () => {
      step("extract", "Pulling out roles, projects and skills")
      return extractProfile(file)
    }
  )
  const before = await currentKnowledgeBase()
  // The same bytes again carry nothing newer; merging them would undo edits made since.
  if (cached && before) return emptySummary()
  step("facts", "Merging with what is known")
  const profile = before ? mergeProfiles(before.profile, incoming) : incoming
  const source = `resume:${fileName}`
  const drafts = profileChunks(profile, source)
  const existing = await store.facts(drafts.map((d) => d.id))
  const changes: FactChange[] = drafts.map((d) => {
    const old = existing.get(d.id)
    const kept =
      old && old.status !== "retired" && old.contentHash === contentHash(d)
    return {
      op: "upsert",
      fact: kept
        ? { ...d, status: old.status, note: old.note, source: old.source }
        : d,
    }
  })
  unlessCancelled()
  step("embed", `Embedding and saving ${drafts.length} facts`)
  const summary = await applyChanges(changes, source, `Read ${fileName}`)
  await store.saveProfile({
    profile,
    preferences: before?.preferences ?? emptyPreferences,
    resumeFileName: fileName,
  })
  step("conflicts", "Checking new facts against older ones")
  summary.conflicts = await checkConflicts(
    [...summary.added, ...summary.updated],
    source
  )
  return summary
}
