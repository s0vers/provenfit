import { expect, test } from "vitest"

import { GET } from "@/app/api/health/route"

test("the health route answers ok when the database is reachable, and says where the model stands", async () => {
  const response = await GET()
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ ok: true, embedder: "idle" })
})
