import { expect, test } from "vitest"

import { labelProblems, readEvalSet, readLabels } from "./labels"

test("every label names a fact in the copy and a turn or requirement in the eval set", async () => {
  expect(await labelProblems(readEvalSet(), readLabels())).toEqual([])
})
