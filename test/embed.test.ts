import { expect, test } from "vitest"

import { dimensions, fitted } from "@/lib/knowledge/embed"

test("a wider embedding is cut to the column's width and made unit length again", () => {
  const wide = Array.from({ length: 1024 }, (_, at) => (at < dimensions ? 3 : 4))
  const cut = fitted(wide)
  expect(cut).toHaveLength(dimensions)
  expect(Math.hypot(...cut)).toBeCloseTo(1, 10)
  expect(new Set(cut).size).toBe(1)
})

test("an embedding of the column's width is kept as it is, and a narrower one is refused", () => {
  const exact = Array.from({ length: dimensions }, () => 0.5)
  expect(fitted(exact)).toBe(exact)
  expect(() => fitted([1, 0])).toThrow(/768/)
})
