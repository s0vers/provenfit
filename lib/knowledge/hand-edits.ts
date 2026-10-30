import "server-only"

import { query } from "@/lib/db"
import type { ChangeSummary, FactEvent, FactSnapshot } from "@/lib/domain"
import { applyChanges } from "@/lib/knowledge/facts"
import { syncProfile } from "@/lib/knowledge/profile-sync"
import { UserFacing } from "@/lib/knowledge/user-facing"
import { store } from "@/lib/store"

/** Confirms or retires one fact by hand, from the review queue or the facts list. */
export async function setFactStatus(
  id: string,
  status: "confirmed" | "retired"
): Promise<ChangeSummary> {
  const fact = (await store.facts([id])).get(id)
  if (!fact || fact.status === "retired")
    throw new UserFacing("That fact is no longer active.", 409)
  const summary = await applyChanges(
    [
      status === "retired"
        ? { op: "retire", id }
        : {
            op: "upsert",
            fact: { ...fact, status: "confirmed", note: "", source: "you" },
          },
    ],
    "you",
    status === "retired" ? "Retired by you" : "Confirmed by you"
  )
  await syncProfile({ ...fact, status })
  return summary
}

/**
 * Undoes one change while it is still the fact's latest: an addition is retired, and an update or a
 * retirement puts the earlier version back. Undoing an older change would silently discard the newer one.
 */
export async function revertEvent(eventId: number): Promise<ChangeSummary> {
  const [event] = await query<{
    chunk_id: string
    action: FactEvent["action"]
    before: FactSnapshot | null
    latest: boolean
  }>(
    `select e.chunk_id, e.action, e.before, e.id = (select max(id) from chunk_events where chunk_id = e.chunk_id) as latest
     from chunk_events e where e.id = $1`,
    [eventId]
  )
  if (!event) throw new UserFacing("That change is not in the history.", 404)
  if (!event.latest)
    throw new UserFacing(
      "This fact changed again since. Undo the newer change first.",
      409
    )
  const current = (await store.facts([event.chunk_id])).get(event.chunk_id)
  if (!current) throw new UserFacing("That fact no longer exists.", 404)
  const before = event.action === "added" ? null : event.before
  const summary = await applyChanges(
    [
      before
        ? { op: "upsert", fact: { ...current, ...before, source: "you" } }
        : { op: "retire", id: event.chunk_id },
    ],
    "you",
    !before
      ? "Undid adding it"
      : event.action === "retired"
        ? "Undid retiring it"
        : "Undid the change"
  )
  const after = (await store.facts([event.chunk_id])).get(event.chunk_id)
  if (after) await syncProfile(after, { add: event.action === "retired" })
  return summary
}
