// Checks the provider switch with no network and no database: for each provider it sets the env, runs the app's
// own generateJson and searchWebForJobs against a stubbed fetch, and asserts on the request each would send.
// Usage: node --no-warnings --import ./scripts/ts-register.mjs scripts/check-providers.mjs
import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"

import { z } from "zod"

process.env.DATABASE_URL = "postgres://none:none@127.0.0.1:1/none"
const { aiSetup, modelFor } = await import("../lib/ai.ts")
const { generateJson } = await import("../lib/llm.ts")
const { searchWebForJobs, WebSearchUnavailable } = await import("../lib/jobs/web-search.ts")
const { costUsd } = await import("../lib/pricing.ts")

const VARS = [
  "AI_PROVIDER",
  "AI_BASE_URL",
  "AI_API_KEY",
  "AI_MODEL_SMART",
  "AI_MODEL_MID",
  "AI_MODEL_FAST",
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "OPENAI_API_KEY",
  "GOOGLE_GENERATIVE_AI_API_KEY",
]
const setEnv = (vars) => {
  for (const name of VARS) delete process.env[name]
  Object.assign(process.env, vars)
}

let sent = []
/** A canned provider reply; without one, every request fails with a 400 so it is captured and not retried. */
let reply = null
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } })
globalThis.fetch = async (url, init) => {
  if (String(url).includes("grounding-api-redirect")) return new Response(null, { status: 302, headers: { location: "https://jobs.example.com/google-a" } })
  sent.push({ url: String(url), body: JSON.parse(String(init.body)) })
  return reply ? json(reply) : json({ error: { message: "stubbed", type: "invalid_request_error" } }, 400)
}
const request = async (run) => {
  sent = []
  await run().catch(() => {})
  assert.equal(sent.length, 1, "exactly one request, no retries")
  return sent[0]
}

const pdf = (await readFile("scripts/fixtures/sample-resume.pdf")).toString("base64")
const judgeCall = () =>
  generateJson(z.object({ score: z.number() }), {
    purpose: "judge",
    context: "CONTEXT BLOCK",
    system: "SYSTEM BLOCK",
    parts: [{ type: "text", text: "posting text" }, { type: "pdf", data: pdf }],
  })
const criteria = { query: "Frontend Engineer", location: "", remoteOnly: false, sources: ["web"], minScore: 70, maxJudged: 6, maxGenerated: 0, includeSeen: true, onlyEligible: true }
const searchCall = () => searchWebForJobs({ criteria, titles: [criteria.query], home: null })
const has = (value, needle) => JSON.stringify(value).includes(needle)
const posting = (url) => ({ title: "Frontend Engineer", company: "Example", location: "Remote", remote: true, url, description: "A role.", postedAt: "" })
const postingsText = (...urls) => JSON.stringify({ postings: urls.map(posting) })

const checks = {
  setup() {
    setEnv({})
    assert.match(aiSetup().problem, /ANTHROPIC_API_KEY, OPENAI_API_KEY, or GOOGLE_GENERATIVE_AI_API_KEY/)
    setEnv({ OPENAI_API_KEY: "", GOOGLE_GENERATIVE_AI_API_KEY: "g-test" })
    assert.equal(aiSetup().provider, "google", "an empty key does not select its provider")
    setEnv({ ANTHROPIC_API_KEY: "a-test", OPENAI_API_KEY: "o-test" })
    assert.equal(aiSetup().provider, "anthropic", "Anthropic wins when several keys are set")
    setEnv({ ANTHROPIC_AUTH_TOKEN: "a-token" })
    assert.equal(aiSetup().provider, "anthropic", "ANTHROPIC_AUTH_TOKEN selects Anthropic")
    setEnv({ AI_PROVIDER: "bogus" })
    assert.match(aiSetup().problem, /Set it to anthropic, openai, google, or openai-compatible/)
    setEnv({ AI_PROVIDER: "openai", ANTHROPIC_API_KEY: "a-test" })
    assert.match(aiSetup().problem, /OPENAI_API_KEY is not set/)
    setEnv({ AI_PROVIDER: "openai-compatible" })
    assert.match(aiSetup().problem, /AI_BASE_URL is not set/)
    setEnv({ AI_BASE_URL: "http://localhost:11434/v1" })
    assert.match(aiSetup().problem, /Set AI_MODEL_SMART/, "an endpoint alone is inferred, then asks for a model")
    setEnv({ ANTHROPIC_API_KEY: "a-test", AI_MODEL_FAST: "claude-sonnet-5-5" })
    assert.deepEqual(aiSetup().models, { smart: "claude-opus-5-5", mid: "claude-sonnet-5-5", fast: "claude-sonnet-5-5" })
    setEnv({})
    assert.throws(() => modelFor("judge"), /No model provider is set up/)
  },

  async anthropic() {
    setEnv({ ANTHROPIC_API_KEY: "a-test" })
    assert.deepEqual(aiSetup(), {
      ok: true,
      provider: "anthropic",
      models: { smart: "claude-opus-5-5", mid: "claude-sonnet-5-5", fast: "claude-haiku-5-5" },
      webSearch: true,
    })
    const judge = await request(judgeCall)
    assert.equal(judge.url, "https://api.anthropic.com/v1/messages")
    assert.equal(judge.body.model, "claude-opus-5-5")
    assert.equal(judge.body.output_config.effort, "low")
    assert.ok(judge.body.output_config.format, "structured output through output_config.format")
    assert.deepEqual(
      judge.body.system.map((b) => [b.text, b.cache_control?.type]),
      [["CONTEXT BLOCK", "ephemeral"], ["SYSTEM BLOCK", "ephemeral"]],
      "context and system prompt each carry a cache breakpoint"
    )
    assert.ok(has(judge.body.messages, '"type":"document"'), "the PDF goes as a document block")
    assert.equal(judge.body.fallbacks, "default", "Opus gets the server-side refusal fallback")

    const search = await request(searchCall)
    assert.equal(search.body.model, "claude-haiku-5-5")
    assert.deepEqual(search.body.tools.map((t) => t.type), ["web_search_20250305", "web_fetch_20250910"])
    assert.equal(search.body.tools[0].max_uses, 5)
    assert.equal(search.body.output_config.effort, "high")
    assert.equal(search.body.fallbacks, undefined, "web search has no fallback")

    const chat = modelFor("chat")
    assert.equal(chat.modelId, "claude-opus-5-5")
    assert.deepEqual(chat.settings.providerOptions.anthropic, {
      effort: "low",
      thinking: { type: "adaptive", blockBinding: { prefixMismatchBehavior: "drop_block" } },
    })
  },

  async openai() {
    setEnv({ OPENAI_API_KEY: "o-test" })
    const judge = await request(judgeCall)
    assert.equal(judge.url, "https://api.openai.com/v1/responses")
    assert.equal(judge.body.model, "gpt-6-astra")
    assert.deepEqual(judge.body.reasoning, { effort: "low" }, "effort alone, no reasoning summaries")
    assert.equal(judge.body.text?.format?.type, "json_schema")
    assert.ok(has(judge.body.input, "input_file"), "the PDF goes as an input file")

    const search = await request(searchCall)
    assert.equal(search.body.model, "gpt-6-luna")
    assert.ok(search.body.tools.some((t) => t.type === "web_search"))
    assert.equal(search.body.reasoning?.effort, "high")
  },

  async google() {
    setEnv({ GOOGLE_GENERATIVE_AI_API_KEY: "g-test", AI_MODEL_SMART: "gemini-test-override" })
    const judge = await request(judgeCall)
    assert.match(judge.url, /generativelanguage\.googleapis\.com\/.*models\/gemini-test-override:generateContent/)
    assert.ok(judge.body.generationConfig.responseJsonSchema, "structured output through responseJsonSchema")
    assert.ok(has(judge.body.generationConfig.thinkingConfig, "low") || has(judge.body.generationConfig.thinkingConfig, "LOW"))
    assert.ok(has(judge.body.contents, "application/pdf"), "the PDF goes inline")

    const search = await request(searchCall)
    assert.match(search.url, /models\/gemini-3\.5-flash-lite:generateContent/)
    assert.ok(has(search.body.tools, "googleSearch") && has(search.body.tools, "urlContext"))
  },

  async "openai-compatible"() {
    setEnv({ AI_PROVIDER: "openai-compatible", AI_BASE_URL: "http://localhost:11434/v1", AI_MODEL_SMART: "llama-test" })
    assert.deepEqual(aiSetup(), {
      ok: true,
      provider: "openai-compatible",
      models: { smart: "llama-test", mid: "llama-test", fast: "llama-test" },
      webSearch: false,
    })
    const judge = await request(judgeCall)
    assert.equal(judge.url, "http://localhost:11434/v1/chat/completions")
    assert.equal(judge.body.model, "llama-test")
    assert.equal(judge.body.response_format?.type, "json_schema")
    assert.equal(judge.body.reasoning_effort, undefined, "local servers keep their own reasoning default")
    assert.ok(has(judge.body.messages, "Jordan Rivera"), "a PDF arrives as its text")
    assert.ok(!has(judge.body.messages, "application/pdf"))

    sent = []
    await assert.rejects(searchCall, (e) => e instanceof WebSearchUnavailable && /no built-in web search/.test(e.message))
    assert.equal(sent.length, 0, "no request when the provider has no search")
  },

  async grounding() {
    setEnv({ ANTHROPIC_API_KEY: "a-test" })
    reply = {
      id: "msg_test",
      type: "message",
      role: "assistant",
      model: "claude-haiku-5-5",
      content: [
        { type: "server_tool_use", id: "srvtoolu_1", name: "web_search", input: { query: "frontend jobs" } },
        {
          type: "web_search_tool_result",
          tool_use_id: "srvtoolu_1",
          content: [{ type: "web_search_result", url: "https://jobs.example.com/a", title: "A", encrypted_content: "x", page_age: null }],
        },
        { type: "text", text: postingsText("https://jobs.example.com/a?utm_source=x", "https://jobs.example.com/invented") },
      ],
      stop_reason: "end_turn",
      stop_sequence: null,
      usage: { input_tokens: 10, output_tokens: 5, server_tool_use: { web_search_requests: 1 } },
    }
    const kept = await searchCall()
    assert.deepEqual(kept.map((p) => p.url), ["https://jobs.example.com/a?utm_source=x"], "a searched link is kept, an invented one dropped")

    setEnv({ GOOGLE_GENERATIVE_AI_API_KEY: "g-test" })
    reply = {
      candidates: [
        {
          content: { role: "model", parts: [{ text: postingsText("https://jobs.example.com/google-a", "https://jobs.example.com/google-invented") }] },
          finishReason: "STOP",
          groundingMetadata: {
            webSearchQueries: ["frontend jobs"],
            groundingChunks: [{ web: { uri: "https://vertexaisearch.cloud.google.com/grounding-api-redirect/abc", title: "example.com" } }],
          },
        },
      ],
      usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 },
    }
    const googleKept = await searchCall()
    assert.deepEqual(googleKept.map((p) => p.url), ["https://jobs.example.com/google-a"], "a Google grounding link counts as the page it redirects to")
    reply = null
  },

  pricing() {
    const usage = { inputTokens: 1_000_000, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, webSearches: 1 }
    assert.equal(costUsd("claude-haiku-5-5", usage), 0.1 + 0.01)
    assert.equal(costUsd("gpt-6-luna", usage), 0.1 + 0.01)
    assert.equal(costUsd("gemini-3.5-flash-lite", usage), 0.3 + 0.014)
    assert.equal(costUsd("llama-test", usage), null, "an unknown model stays unpriced")
  },
}

for (const [name, check] of Object.entries(checks)) {
  await check()
  console.log(`ok ${name}`)
}
console.log("all provider checks passed")
process.exit(0)
