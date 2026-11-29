import { pipeline } from "@huggingface/transformers"
import { expect, test, vi } from "vitest"

import { embed, embedderState, loadEmbedder } from "@/lib/knowledge/embed"

vi.mock("@huggingface/transformers", () => ({ env: {}, pipeline: vi.fn() }))

test("a model that failed to load is loaded again at its next use, and the state says each", async () => {
  const model = async () => ({ tolist: () => [new Array(768).fill(0)] })
  vi.mocked(pipeline)
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(model as never)
  expect(embedderState()).toBe("idle")

  const first = loadEmbedder()
  expect(embedderState()).toBe("loading")
  await expect(first).rejects.toThrow("offline")
  expect(embedderState()).toBe("failed")

  await expect(embed(["React"], "query")).resolves.toHaveLength(1)
  expect(embedderState()).toBe("ready")
  expect(pipeline).toHaveBeenCalledTimes(2)
})
