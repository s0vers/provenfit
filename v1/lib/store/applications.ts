import "server-only"

import type { Application } from "@/lib/domain"
import { query } from "@/lib/db"

export class StaleApplication extends Error {
  constructor() {
    super(
      "This application changed in another tab or request while this one was working. Reload to see the latest version, then try again."
    )
  }
}

export const applicationStore = {
  application: async (id: string) =>
    (
      await query<{ doc: Application }>(
        "select doc from applications where id = $1",
        [id]
      )
    )[0]?.doc ?? null,
  /**
   * Saves only over the revision `app` was read at. Edits run for minutes, so a request working from an older
   * copy would otherwise overwrite another tab's edit, and its undo history, without a trace.
   */
  async saveApplication(app: Application): Promise<Application> {
    const saved = { ...app, revision: (app.revision ?? 0) + 1 }
    const rows = await query<{ id: string }>(
      `insert into applications (id, run_id, created_at, doc) values ($1, $2, $3, $4)
       on conflict (id) do update set doc = $4
       where coalesce((applications.doc->>'revision')::int, 0) = $5
       returning id`,
      [app.id, app.runId, app.createdAt, saved, app.revision ?? 0]
    )
    if (!rows.length) throw new StaleApplication()
    return saved
  },

  /**
   * Applies `change` to the latest saved copy, so a slow edit keeps whatever another request saved in the
   * meantime to fields it does not own. `change` throws StaleApplication when the copy it worked from is out of
   * date for the fields it does own. A race between reading and saving is retried.
   */
  async updateApplication(
    id: string,
    change: (latest: Application) => Application
  ): Promise<Application> {
    for (let attempt = 0; ; attempt++) {
      const latest = await applicationStore.application(id)
      if (!latest) throw new Error("Application not found.")
      try {
        return await applicationStore.saveApplication(change(latest))
      } catch (error) {
        if (!(error instanceof StaleApplication) || attempt === 2) throw error
      }
    }
  },
  applications: async () =>
    (
      await query<{ doc: Application }>(
        "select doc from applications order by created_at desc"
      )
    ).map((r) => r.doc),
}
