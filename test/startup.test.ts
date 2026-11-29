import { beforeEach, expect, test, vi } from "vitest"

import { register } from "@/instrumentation"
import { loadEmbedder } from "@/lib/knowledge/embed"
import { refreshMap } from "@/lib/knowledge/map"

vi.mock("@/lib/db/migrate", () => ({ migrate: vi.fn(async () => {}) }))
vi.mock("@/lib/knowledge/map", () => ({ refreshMap: vi.fn(async () => {}) }))
vi.mock("@/lib/knowledge/embed", () => ({ loadEmbedder: vi.fn() }))

beforeEach(() => {
  vi.stubEnv("NEXT_RUNTIME", "nodejs")
  vi.mocked(loadEmbedder).mockReset()
})

test("the app starts loading the embedding model once the map is built, without waiting for it", async () => {
  vi.mocked(loadEmbedder).mockReturnValue(new Promise(() => {}))
  await register()
  expect(loadEmbedder).toHaveBeenCalledOnce()
  expect(vi.mocked(refreshMap).mock.invocationCallOrder[0]).toBeLessThan(
    vi.mocked(loadEmbedder).mock.invocationCallOrder[0],
  )
})

test("a model that fails to load never stops the app from starting", async () => {
  const logged = vi.spyOn(console, "error").mockImplementation(() => {})
  vi.mocked(loadEmbedder).mockRejectedValue(new Error("offline"))
  await expect(register()).resolves.toBeUndefined()
  await vi.waitFor(() => expect(logged).toHaveBeenCalled())
  logged.mockRestore()
})
