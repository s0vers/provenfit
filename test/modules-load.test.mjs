import assert from "node:assert/strict"
import { readdirSync } from "node:fs"
import { test } from "node:test"

// Node strips TypeScript types but rejects syntax that needs compiling, such as parameter properties and enums.
// Every lib module must load under plain Node, or the eval scripts and these tests cannot import it.
const modules = readdirSync(new URL("../lib/", import.meta.url), {
  recursive: true,
})
  .map((f) => f.replace(/\\/g, "/"))
  .filter((f) => f.endsWith(".ts"))

for (const file of modules) {
  test(`lib/${file} loads under plain Node`, async () => {
    await import(`@/lib/${file.replace(/\.ts$/, "")}`)
  })
}

test("UserFacing carries its status", async () => {
  const { UserFacing } = await import("@/lib/knowledge")
  const error = new UserFacing("That change is not in the history.", 404)
  assert.equal(error.status, 404)
  assert.equal(error.message, "That change is not in the history.")
  assert.ok(error instanceof Error)
})
