import "server-only"

import { query } from "@/lib/db"

export const diagnosticStore = {
  async system() {
    const [row] = await query<{
      postgres: string
      pgvector: string
      jobs: string
      vectors: string
    }>(
      `select current_setting('server_version') as postgres,
              (select extversion from pg_extension where extname = 'vector') as pgvector,
              (select count(*) from jobs) as jobs,
              (select count(*) from jobs) + (select count(*) from chunks where status <> 'retired') as vectors`
    )
    return {
      postgres: row.postgres.split(" ")[0],
      pgvector: row.pgvector,
      jobs: Number(row.jobs),
      vectors: Number(row.vectors),
    }
  },

  /** Every model call of a run, including the applications written from it, grouped by step and model. */
  runTrace(runId: string) {
    return traceBy("run_id", runId)
  },

  /** Every model call one task made, grouped the same way: what that operation cost. */
  taskTrace(taskId: string) {
    return traceBy("task_id", taskId)
  },
}

function traceBy(column: "run_id" | "task_id", id: string) {
  return query<{
    purpose: string
    provider: string
    model: string
    calls: string
    failed: string
    input_tokens: string
    output_tokens: string
    cache_read_tokens: string
    cache_write_tokens: string
    web_searches: string
    latency_ms: string
  }>(
    `select purpose, provider, model, count(*) as calls, count(*) filter (where not ok) as failed,
            sum(input_tokens) as input_tokens, sum(output_tokens) as output_tokens,
            sum(cache_read_tokens) as cache_read_tokens, sum(cache_write_tokens) as cache_write_tokens,
            sum(web_searches) as web_searches, sum(latency_ms) as latency_ms
     from llm_calls where ${column} = $1 group by purpose, provider, model order by min(created_at)`,
    [id]
  )
}
