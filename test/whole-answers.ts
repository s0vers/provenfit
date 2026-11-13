import { simulateReadableStream } from "ai"
import type { MockLanguageModelV4 as Model } from "ai/test"
import { vi } from "vitest"

type Streamed = Awaited<ReturnType<Model["doStream"]>>["stream"]
type Part = Streamed extends ReadableStream<infer One> ? One : never

// Provenfit reads every model answer as a stream, since that is the one way every provider and gateway
// answers reliably. Most tests care what a model answers, not how it arrives, and give a stand-in model a
// whole answer. Here a stand-in given only whole answers serves each one as a stream, so those tests say
// what they mean and still count their calls in doGenerateCalls.
vi.mock("ai/test", async (original) => {
  const real = await original<typeof import("ai/test")>()
  type Config = NonNullable<ConstructorParameters<typeof real.MockLanguageModelV4>[0]>
  class MockLanguageModelV4 extends real.MockLanguageModelV4 {
    constructor(config: Config = {}) {
      super(config)
      if (config.doStream) return
      this.doStream = async (options) => {
        const whole = await this.doGenerate(options)
        const chunks = whole.content.flatMap((part, index): Part[] =>
          part.type === "text"
            ? [
                { type: "text-start", id: String(index) },
                { type: "text-delta", id: String(index), delta: part.text },
                { type: "text-end", id: String(index) },
              ]
            : [part as Part],
        )
        return {
          stream: simulateReadableStream<Part>({
            chunks: [
              ...chunks,
              { type: "finish", finishReason: whole.finishReason, usage: whole.usage },
            ],
          }),
        }
      }
    }
  }
  return { ...real, MockLanguageModelV4 }
})
