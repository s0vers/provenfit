import { afterAll, expect, test } from "vitest"

import { pool } from "@/lib/db/client"
import { mentions } from "@/lib/jobs/terms"
import { proposeFrom } from "@/lib/skills/learn-from-feedback"

const posting = { title: "Senior Frontend Engineer", company: "Cobalt Harbor" }
const context = { unattended: false }

afterAll(() => pool.end())

test("a general preference becomes a learning with words a posting would use", async () => {
  const avoid = await proposeFrom(
    posting,
    "They want me on call every third week and I am done with that",
    context,
  )
  console.log(avoid)
  expect(avoid?.direction).toBe("avoid")
  expect(avoid?.statement).toMatch(/on.call/i)
  // The terms must find a posting that says it the usual way.
  const says = "You will join our on-call rotation and carry a pager one week in six."
  expect(avoid?.terms.some((term) => mentions(says, term))).toBe(true)
  expect(avoid!.terms.length).toBeLessThanOrEqual(5)

  const prefer = await proposeFrom(
    posting,
    "It is in an office five days a week. I only want fully remote jobs.",
    context,
  )
  console.log(prefer)
  expect(prefer).not.toBeNull()
  // Either framing is right, as long as its words point the right way.
  const office = "This role is on-site in our Chicago office, five days a week."
  const remote = "This is a fully remote role, open to anyone in the United States."
  const found = (text: string) => prefer!.terms.some((term) => mentions(text, term))
  expect(prefer!.direction === "avoid" ? found(office) : found(remote)).toBe(true)
})

test("a reason about this one company or posting is not turned into a rule", async () => {
  for (const reason of [
    "The recruiter was rude to me on the phone",
    "I already applied to this one last month",
    "My friend works there and says the manager is leaving",
  ]) {
    const proposed = await proposeFrom(posting, reason, context)
    console.log(reason, "->", proposed)
    expect(proposed, reason).toBeNull()
  }
})
