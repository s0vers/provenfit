import { describe, expect, it } from "vitest"

import { nextAsk } from "@/components/results/next-ask"

describe("what the GitHub sign-in card asks the server next", () => {
  it("asks about the code a second after the wait GitHub named", () => {
    expect(nextAsk({ state: "waiting", interval: 5 })).toEqual({ ask: "code", after: 6000 })
    expect(nextAsk({ state: "waiting", interval: 10 })).toEqual({ ask: "code", after: 11000 })
  })

  it("asks every four seconds whether repositories are chosen, once signed in without any", () => {
    expect(nextAsk({ state: "connected", login: "jordan", chosen: false })).toEqual({
      ask: "chosen",
      after: 4000,
    })
  })

  it("asks nothing once the sign-in is settled", () => {
    expect(nextAsk({ state: "connected", login: "jordan", chosen: true })).toBeNull()
    expect(nextAsk({ state: "failed", reason: "That code ran out." })).toBeNull()
    expect(nextAsk({ state: "over", login: null })).toBeNull()
  })
})
