import { query } from "@/lib/db/client"
import { getSetting } from "@/lib/settings"

/** Unattended work stopped because today's spending reached the cap, or no cap is set. */
export class BudgetReached extends Error {}

/** Dollars spent on model calls since midnight in the user's time zone. A call with no known price counts as zero. */
export async function spentToday(): Promise<number> {
  const timeZone = (await getSetting("timeZone")) ?? "UTC"
  const [row] = await query<{ spent: string }>(
    `select coalesce(sum(cost_usd), 0) as spent from model_calls
     where created_at >= date_trunc('day', now() at time zone $1) at time zone $1`,
    [timeZone],
  )
  return Number(row.spent)
}

/**
 * What each model read, wrote and cost since midnight in the user's time zone, costliest first, with what has
 * been spent since the start. Tokens are what the provider charges for, so the user is shown them beside dollars.
 */
export async function spendByModel() {
  const timeZone = (await getSetting("timeZone")) ?? "UTC"
  const [today, [ever]] = await Promise.all([
    query<{ model: string; read: string; written: string; cost: string }>(
      `select model,
              sum(input_tokens + cache_read_tokens + cache_write_tokens) as read,
              sum(output_tokens) as written, coalesce(sum(cost_usd), 0) as cost
       from model_calls
       where created_at >= date_trunc('day', now() at time zone $1) at time zone $1
       group by model order by 4 desc, 2 desc`,
      [timeZone],
    ),
    query<{ cost: string }>("select coalesce(sum(cost_usd), 0) as cost from model_calls"),
  ])
  return {
    models: today.map((row) => ({
      model: row.model,
      read: Number(row.read),
      written: Number(row.written),
      cost: Number(row.cost),
    })),
    ever: Number(ever.cost),
  }
}

/** Throws unless unattended work may spend more today. Work the user asked for is never stopped by the budget. */
export async function assertWithinBudget() {
  const budget = await getSetting("dailyBudgetUsd")
  if (budget === null) throw new BudgetReached("No daily budget is set.")
  if ((await spentToday()) >= budget) throw new BudgetReached("Today's budget is spent.")
}
