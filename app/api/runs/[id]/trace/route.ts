import { costUsd } from "@/lib/pricing"
import { store } from "@/lib/store"

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const rows = await store.runTrace(id)
  return Response.json(
    rows.map((r) => {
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
  )
}
