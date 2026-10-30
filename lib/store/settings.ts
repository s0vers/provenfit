import "server-only"

import type { DailySearch, SearchCriteria, SearchPlan } from "@/lib/domain"
import { query } from "@/lib/db"

export const settingsStore = {
  dailySearch: async (): Promise<DailySearch | null> => {
    const [row] = await query<{
      enabled: boolean
      criteria: SearchCriteria
      updated_at: Date
    }>("select enabled, criteria, updated_at from daily_search")
    return row
      ? {
          enabled: row.enabled,
          criteria: row.criteria,
          updatedAt: row.updated_at.toISOString(),
        }
      : null
  },
  saveDailySearch: (enabled: boolean, criteria: SearchCriteria) =>
    query(
      `insert into daily_search (id, enabled, criteria) values (1, $1, $2)
       on conflict (id) do update set enabled = $1, criteria = $2, updated_at = now()`,
      [enabled, criteria]
    ),

  searchPlan: async () =>
    (await query<{ plan: SearchPlan }>("select plan from search_plan"))[0]
      ?.plan ?? null,
  saveSearchPlan: (plan: SearchPlan) =>
    query(
      "insert into search_plan (id, plan) values (1, $1) on conflict (id) do update set plan = $1",
      [plan]
    ),
}
