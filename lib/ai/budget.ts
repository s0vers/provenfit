import { PlainError } from "@/lib/ai/plain"
import { query } from "@/lib/db/client"
import { costUsd, type Usage } from "@/lib/ai/prices"
import { modelFor, type Tier } from "@/lib/ai/provider"
import { getSetting } from "@/lib/settings"

/** Unattended work stopped because today's spending reached the cap, or no cap is set. */
export class BudgetReached extends PlainError {}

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

// Enough runs for one odd run not to decide the estimate, and few enough to follow a change in the prompts soon.
const runsCounted = 5

/**
 * What one run of a skill will cost, priced at the models each tier uses now: the median of its last few runs
 * here, or `typical` for a skill that has not run yet. A run is the skill's calls in one task. Priced now, not
 * as recorded, so a change of provider or gateway shows at once. Null when a model has no known price.
 */
export async function estimateRun(
  skill: string,
  typical: Partial<Record<Tier, { input: number; output: number }>>,
): Promise<number | null> {
  const rows = await query<{
    task_id: string
    tier: Tier
    input: number
    output: number
    cache_read: number
    cache_write: number
  }>(
    `with runs as (
       select task_id from model_calls where skill = $1 and task_id is not null
       group by task_id order by max(created_at) desc limit $2
     )
     select task_id, tier, sum(input_tokens)::int as input, sum(output_tokens)::int as output,
            sum(cache_read_tokens)::int as cache_read, sum(cache_write_tokens)::int as cache_write
     from model_calls join runs using (task_id) where skill = $1 group by task_id, tier`,
    [skill, runsCounted],
  )
  const runs = new Map<string, Partial<Record<Tier, Usage>>>()
  for (const row of rows)
    runs.set(row.task_id, {
      ...runs.get(row.task_id),
      [row.tier]: {
        inputTokens: row.input,
        outputTokens: row.output,
        cacheReadTokens: row.cache_read,
        cacheWriteTokens: row.cache_write,
      },
    })
  if (!runs.size)
    runs.set("typical", {
      ...Object.fromEntries(
        Object.entries(typical).map(([tier, { input, output }]) => [
          tier,
          { inputTokens: input, outputTokens: output, cacheReadTokens: 0, cacheWriteTokens: 0 },
        ]),
      ),
    })
  const models = new Map<Tier, string>()
  const priced: (number | null)[] = []
  for (const run of runs.values()) {
    let usd: number | null = 0
    for (const [tier, usage] of Object.entries(run) as [Tier, Usage][]) {
      if (!models.has(tier)) models.set(tier, (await modelFor(tier)).id)
      const cost = costUsd(models.get(tier)!, usage)
      usd = cost === null || usd === null ? null : usd + cost
    }
    priced.push(usd)
  }
  if (priced.includes(null)) return null
  const sorted = (priced as number[]).sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}
