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
  const india = home("Bengaluru, India")
  assert.equal(eligibility(job("APAC"), india).verdict, "eligible")
  const us = home("United States")
  assert.equal(eligibility(job("Remote (UK only)"), us).verdict, "ineligible")
})

test("placeTerms returns every spelling plus the regions that admit the country", () => {
  const terms = placeTerms("USA")
  for (const t of ["united states", "us", "north america", "americas"])
    assert.ok(terms.includes(t), t)
})

const verdicts = (where, cases) =>
  Object.fromEntries(
    Object.keys(cases).map((l) => [l, eligibility(job(l, cases[l].remote ?? true), where).verdict])
  )
const expected = (cases) =>
  Object.fromEntries(Object.entries(cases).map(([l, c]) => [l, c.verdict]))

for (const [location, cases] of Object.entries({
  "Munich, Germany": {
    "Berlin, Germany": { remote: false, verdict: "eligible" },
    "Remote - Deutschland": { verdict: "eligible" },
    "Remote (EU)": { verdict: "eligible" },
    "Remote, EMEA": { verdict: "eligible" },
    "Remote - India": { verdict: "ineligible" },
    "Remote, Texas": { verdict: "ineligible" },
    "Paris, France": { remote: false, verdict: "ineligible" },
    Remote: { verdict: "unclear" },
  },
  "Pune, India": {
    "Bengaluru, India": { remote: false, verdict: "eligible" },
    "Remote (India)": { verdict: "eligible" },
    "Remote - South Asia": { verdict: "eligible" },
    "Remote, APAC": { verdict: "eligible" },
    "Remote (EU only)": { verdict: "ineligible" },
    "Remote - Brazil": { verdict: "ineligible" },
  },
  "São Paulo, Brazil": {
    "Rio de Janeiro, Brasil": { remote: false, verdict: "eligible" },
    "Remote - LATAM": { verdict: "eligible" },
    "Remote, Americas": { verdict: "eligible" },
    "Remote (US only)": { verdict: "ineligible" },
    "Remote, Europe": { verdict: "ineligible" },
  },
  "Austin, TX": {
    "New York, NY": { remote: false, verdict: "eligible" },
    "Remote - California": { verdict: "eligible" },
    "Remote (USA)": { verdict: "eligible" },
    "Remote, North America": { verdict: "eligible" },
    "Remote (Canada)": { verdict: "ineligible" },
    "Albuquerque, New Mexico": { remote: false, verdict: "eligible" },
  },
  "Istanbul, Turkey": {
    "Ankara, Türkiye": { remote: false, verdict: "eligible" },
    "Remote - Middle East": { verdict: "eligible" },
    "Remote (UK)": { verdict: "ineligible" },
  },
}))
  test(`a home in ${location} is eligible where it hires there and out where it does not`, () => {
    const where = home(location)
    assert.ok(where, location)
    assert.deepEqual(verdicts(where, cases), expected(cases))
  })

test("a home names its country by any spelling or a US state, and a city alone names none", () => {
  assert.equal(home("Austin, Texas").country, "united states")
  assert.equal(home("Seattle, WA").country, "united states")
  assert.equal(home("London, England").country, "united kingdom")
  assert.equal(home("Berlin"), null)
  // A Mexican home is not a posting in New Mexico.
  assert.equal(
    eligibility(job("Remote - New Mexico"), home("Monterrey, Mexico")).verdict,
    "ineligible"
  )
})
