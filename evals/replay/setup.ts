import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

// Stands in for the provider in `pnpm eval:replay`: a model call with a stored answer streams it back, and one
// without saves its prompt and stops the run, so whoever runs it can write the answer and run again.
import { MockLanguageModelV4 } from "ai/test"
import { simulateReadableStream } from "ai"
import { vi } from "vitest"

import * as provider from "@/lib/ai/provider"

// Answers are keyed by the prompt they answer, so one folder holds every eval's. It holds the user's own data
// when the private eval runs, so it is never committed.
const dir = process.env.REPLAY_DIR ?? "evals/replay/runs"
mkdirSync(join(dir, "prompts"), { recursive: true })
mkdirSync(join(dir, "answers"), { recursive: true })

// The posting is fenced in a tag with a random name each run, so the name is left out of the key.
const keyOf = (prompt: unknown) =>
  createHash("sha256")
    .update(JSON.stringify(prompt).replace(/_[0-9a-f]{12}\b/g, "_x"))
    .digest("hex")
    .slice(0, 10)

const model = new MockLanguageModelV4({
  doStream: async (options) => {
    const key = keyOf(options.prompt)
    const answer = join(dir, "answers", `${key}.json`)
    if (!existsSync(answer)) {
      writeFileSync(
        join(dir, "prompts", `${key}.json`),
        JSON.stringify(
          {
            prompt: options.prompt,
            schema:
              options.responseFormat?.type === "json" ? options.responseFormat.schema : undefined,
          },
          null,
          2,
        ),
      )
      throw Object.assign(new Error(`REPLAY: waiting for an answer to ${key}`), {
        name: "ReplayWait",
      })
    }
    const text = readFileSync(answer, "utf8")
    return {
      stream: simulateReadableStream({
        chunks: [
          { type: "text-start" as const, id: "1" },
          { type: "text-delta" as const, id: "1", delta: text },
          { type: "text-end" as const, id: "1" },
          {
            type: "finish" as const,
            finishReason: { unified: "stop" as const, raw: undefined },
            usage: {
              inputTokens: { total: 0, noCache: 0, cacheRead: 0, cacheWrite: 0 },
              outputTokens: { total: 0, text: 0, reasoning: 0 },
            },
          },
        ],
      }),
    }
  },
})
vi.spyOn(provider, "modelFor").mockResolvedValue({
  model,
  id: "claude-sonnet-5-5",
} as unknown as Awaited<ReturnType<typeof provider.modelFor>>)
