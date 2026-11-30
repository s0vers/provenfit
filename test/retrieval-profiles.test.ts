import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"

import { expect, test } from "vitest"

const dir = path.join(import.meta.dirname, "..", "evals", "retrieval", "profiles")

test("the made-up profiles name no account or site that could be someone's", () => {
  const named = readdirSync(dir).flatMap((profile) =>
    readdirSync(path.join(dir, profile)).flatMap((file) => {
      const text = readFileSync(path.join(dir, profile, file), "utf8")
      return [
        ...text.matchAll(/(?:github|gitlab|linkedin|twitter|x)\.com\/(?:in\/)?([\w.-]+)/g),
        ...text.matchAll(/\b[\w-]+\.(?:dev|io|me|com|org|net|app)\b/g),
      ].map((match) => match[0])
    }),
  )
  const platform = /^(?:github|gitlab|linkedin|twitter|x)\.com$/
  expect(named.filter((one) => !/example/.test(one) && !platform.test(one))).toEqual([])
})
