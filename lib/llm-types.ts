/** Every step that calls a model. Each has its own row in the routing table, and its own label in the trace. */
export type Purpose =
  | "extract-profile"
  | "extract-facts"
  | "screen-posting"
  | "find-conflicts"
  | "extract-requirements"
  | "extract-posting"
  | "extract-ats-keywords"
  | "support-ats-keywords"
  | "rerank"
  | "judge"
  | "write"
  | "revise"
  | "edit-resume"
  | "check-claims"
  | "web-search-jobs"
  | "search-plan"
  | "chat"

export type Provider = "anthropic" | "openai" | "google" | "openai-compatible"

export type LlmPart =
  { type: "text"; text: string } | { type: "pdf"; data: string }

export type LlmRequest = {
  purpose: Purpose
  runId?: string
  /** Reference text that repeats across one purpose's calls, such as the knowledge base. It goes first, so it caches on its own. */
  context?: string
  system: string
  parts: LlmPart[]
}

export type Attempt = {
  provider: Provider
  model: string
  ok: boolean
  latencyMs: number
  inputTokens?: number
  outputTokens?: number
  cacheReadTokens?: number
  cacheWriteTokens?: number
  webSearches?: number
  error?: unknown
}
