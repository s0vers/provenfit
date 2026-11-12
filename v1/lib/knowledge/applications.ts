import "server-only"

import type { Application, ApplicationStatus } from "@/lib/domain"
import { applyChanges, factHeader } from "@/lib/knowledge/facts"
import { currentKnowledgeBase } from "@/lib/knowledge/view"
import { factId } from "@/lib/rag/chunk"
import { store } from "@/lib/store"

const statusWords: Record<string, string> = {
  applied: "applied",
  interviewing: "is interviewing",
  offer: "received an offer",
  rejected: "was rejected",
}

/**
 * The system grows the knowledge base too: once an application leaves draft, it becomes a history fact,
 * so later searches know where the candidate already applied and how it went.
 */
async function recordApplication(app: Application) {
  if (!app.status || app.status === "draft") return
  const kb = await currentKnowledgeBase()
  if (!kb) return
  const company = app.job.company.slice(0, 200)
  const jobTitle = app.job.title.slice(0, 200)
  const title = `Applied to ${company}, ${jobTitle}`
  const day = (app.statusChangedAt ?? app.createdAt).slice(0, 10)
  await applyChanges(
    [
      {
        op: "upsert",
        fact: {
          id: factId("history", company, jobTitle),
          kind: "history",
          title,
          header: factHeader("history", title, kb.profile.name),
          context: "",
          text: `${jobTitle} at ${company} (${app.job.location || "location not stated"}), found by Provenfit with a fit score of ${app.score}. As of ${day} the candidate ${statusWords[app.status]}.`,
          status: "confirmed",
          source: "system",
          note: "",
          updatedAt: "",
        },
      },
    ],
    "system",
    `Application marked ${app.status}`
  )
}

/** Moves an application to `status`. Only a saved status becomes a history fact, so a refused save leaves none. */
export async function moveApplication(id: string, status: ApplicationStatus) {
  const statusChangedAt = new Date().toISOString()
  const saved = await store.updateApplication(id, (latest) => ({
    ...latest,
    status,
    statusChangedAt,
  }))
  await recordApplication(saved).catch((error) =>
    console.error(
      `Saved the status of application ${id}, but not its history fact: ${(error as Error).message}`
    )
  )
  return saved
}
