import "server-only"

import { applicationStore } from "@/lib/store/applications"
import { diagnosticStore } from "@/lib/store/diagnostics"
import { factStore } from "@/lib/store/facts"
import { jobStore } from "@/lib/store/jobs"
import { retrievalStore } from "@/lib/store/retrieval"
import { runStore } from "@/lib/store/runs"
import { seenStore } from "@/lib/store/seen"
import { settingsStore } from "@/lib/store/settings"

export { StaleApplication } from "@/lib/store/applications"
export { orQuery } from "@/lib/store/retrieval"
export { memoryKey } from "@/lib/store/seen"

/** Every Postgres read and write the app makes, one area per file under lib/store/. */
export const store = {
  ...factStore,
  ...retrievalStore,
  ...jobStore,
  ...seenStore,
  ...runStore,
  ...settingsStore,
  ...applicationStore,
  ...diagnosticStore,
}

export function newId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}
