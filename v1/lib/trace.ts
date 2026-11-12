import "server-only"

import { costUsd } from "@/lib/pricing"
import { store } from "@/lib/store"

/** Model calls grouped by step and model, priced. The run trace and the task trace answer in this shape. */
export async function trace(by: { runId: string } | { taskId: string }) {
  const rows = await ("runId" in by
    ? store.runTrace(by.runId)
    : store.taskTrace(by.taskId))
  return rows.map((r) => {
    const usage = {
      inputTokens: Number(r.input_tokens),
      outputTokens: Number(r.output_tokens),
      cacheReadTokens: Number(r.cache_read_tokens),
      cacheWriteTokens: Number(r.cache_write_tokens),
      webSearches: Number(r.web_searches),
    }
    return {
      purpose: r.purpose,
      provider: r.provider,
      model: r.model,
      calls: Number(r.calls),
      failed: Number(r.failed),
      ...usage,
      latencyMs: Number(r.latency_ms),
      costUsd: costUsd(r.model, usage),
    }
  })
}
