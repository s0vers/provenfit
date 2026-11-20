import { expect, test } from "vitest"

import { assertCopyDatabase } from "@/evals/retrieval/guard"

test("the retrieval measure refuses the user's database and every other but its copy", () => {
  expect(() =>
    assertCopyDatabase("postgres://provenfit:provenfit@localhost:7587/provenfit"),
  ).toThrow(/provenfit_99/)
  expect(() =>
    assertCopyDatabase("postgres://provenfit:provenfit@localhost:7587/provenfit_test"),
  ).toThrow()
  expect(() => assertCopyDatabase(undefined)).toThrow()
  expect(() =>
    assertCopyDatabase("postgres://provenfit:provenfit@localhost:7587/provenfit_99"),
  ).not.toThrow()
})
