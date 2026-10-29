import assert from "node:assert/strict"
import { test } from "node:test"

const { FUNNEL, funnelCaps, interleave, reviewSlots } = await import("@/lib/funnel")

test("the rerank window and review count grow with the pool, between their floors and ceilings", () => {
  const small = funnelCaps(40)
  assert.deepEqual(small, { rerank: 40, review: FUNNEL.review.min })
  const daily = funnelCaps(355)
  assert.ok(daily.rerank > FUNNEL.rerank.min && daily.rerank <= FUNNEL.rerank.max)
  assert.ok(daily.review >= FUNNEL.review.min && daily.review <= FUNNEL.review.max)
  const huge = funnelCaps(5000)
  assert.deepEqual(huge, { rerank: FUNNEL.rerank.max, review: FUNNEL.review.max })
  for (const pool of [100, 200, 400, 800]) {
    const caps = funnelCaps(pool)
    assert.ok(caps.rerank >= funnelCaps(pool / 2).rerank)
    assert.ok(caps.review >= funnelCaps(pool / 2).review)
  }
})

test("with room between floor and ceiling, the review count grows with the pool", () => {
  const funnel = { ...FUNNEL, review: { share: 0.04, min: 12, max: 20 } }
  assert.equal(funnelCaps(200, funnel).review, 12)
  assert.equal(funnelCaps(400, funnel).review, 16)
  assert.equal(funnelCaps(1000, funnel).review, 20)
})

test("a pool smaller than the floors is read whole, and never reviewed past its size", () => {
  assert.deepEqual(funnelCaps(5), { rerank: 5, review: 5 })
  assert.deepEqual(funnelCaps(0), { rerank: 0, review: 0 })
})

test("a posting with a stored review frees its slot for the next one down the list", () => {
  const list = ["a", "b", "c", "d", "e", "f"]
  assert.deepEqual(reviewSlots(list, new Set(), 3), ["a", "b", "c"])
  assert.deepEqual(reviewSlots(list, new Set(["a", "c"]), 3), ["b", "d", "e"])
  assert.deepEqual(reviewSlots(list, new Set(list), 3), [])
  // A stored review below the window takes no slot either.
  assert.deepEqual(reviewSlots(list, new Set(["f"]), 3), ["a", "b", "c"])
})

test("a long rerank list is dealt out so each call reads the same spread of ranks", () => {
  const ranks = Array.from({ length: 120 }, (_, i) => i)
  const calls = interleave(ranks, 60)
  assert.equal(calls.length, 2)
  assert.deepEqual(calls[0].slice(0, 3), [0, 2, 4])
  assert.deepEqual(calls[1].slice(0, 3), [1, 3, 5])
  assert.deepEqual(interleave(ranks.slice(0, 60), 60), [ranks.slice(0, 60)])
  assert.equal(interleave(Array.from({ length: 121 }), 60).length, 3)
  assert.ok(interleave(Array.from({ length: 121 }), 60).every((c) => c.length <= 60))
})
