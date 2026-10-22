import assert from "node:assert/strict"
import { test } from "node:test"

import { orQuery } from "@/lib/store"

test("a keyword query keeps C++ and C# but drops a bare letter", () => {
  assert.equal(orQuery("Senior C++ engineer"), "senior | c | engineer")
  assert.equal(orQuery("F# and C# services"), "f | c | services")
  assert.equal(orQuery("Plan A or plan B"), "plan")
  assert.equal(orQuery("the and of"), "zzznomatch")
})
