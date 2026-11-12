import { expect, test } from "vitest"

import { GET } from "@/app/api/health/route"

test("the health route answers ok", async () => {
  const response = GET()
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ ok: true })
})
