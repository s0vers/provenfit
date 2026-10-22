import assert from "node:assert/strict"
import { test } from "node:test"

import { eligibility, homeFrom, placeTerms } from "@/lib/eligibility"

const home = (location) => homeFrom({ location }, { locations: [] })

const job = (location, remote = true) => ({ location, remote })

test("country aliases and regions make a home eligible for the spellings boards use", () => {
  const us = home("Austin, United States")
  for (const where of ["Remote, USA", "US", "Remote - North America"])
    assert.equal(eligibility(job(where), us).verdict, "eligible", where)

  const uk = home("London, United Kingdom")
  assert.equal(eligibility(job("Remote (UK)"), uk).verdict, "eligible")

  const de = home("Berlin, Germany")
  for (const where of ["Remote - Europe", "EMEA"])
    assert.equal(eligibility(job(where), de).verdict, "eligible", where)
})

test("a South Asian home still matches APAC, and a US home is out of a UK-only posting", () => {
  const bd = home("Dhaka, Bangladesh")
  assert.equal(eligibility(job("APAC"), bd).verdict, "eligible")
  const us = home("United States")
  assert.equal(eligibility(job("Remote (UK only)"), us).verdict, "ineligible")
})

test("placeTerms returns every spelling plus the regions that admit the country", () => {
  const terms = placeTerms("USA")
  for (const t of ["united states", "us", "north america", "americas"])
    assert.ok(terms.includes(t), t)
})
