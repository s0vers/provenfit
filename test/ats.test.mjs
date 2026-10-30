import assert from "node:assert/strict"
import { test } from "node:test"

import { homeFrom } from "@/lib/eligibility"
import { atsApis, toDescribe } from "@/lib/jobs/ats"

// Trimmed from real responses on 2026-10-27.
test("Greenhouse listings take the title, location, link, first publish date, and workplace type", () => {
  const listings = atsApis.greenhouse.parse({
    jobs: [
      {
        absolute_url:
          "https://job-boards.greenhouse.io/10beauty/jobs/5259160007",
        location: { name: "Burlington, Massachusetts, United States" },
        metadata: null,
        id: 5259160007,
        updated_at: "2026-10-08T10:10:24-04:00",
        title: "Associate Quality Test Engineer ",
        company_name: "10Beauty",
        first_published: "2026-10-08T10:10:24-04:00",
      },
      {
        absolute_url: "https://careers.airbnb.com/positions/7300001",
        location: { name: "United States" },
        metadata: [
          {
            id: 9245691,
            name: "Is this job part of ACC?",
            value: false,
            value_type: "yes_no",
          },
          {
            id: 10216612,
            name: "Workplace Type",
            value: "Remote",
            value_type: "single_select",
          },
        ],
        id: 7300001,
        updated_at: "2026-10-20T09:00:00-07:00",
        title: "Senior Software Engineer, Payments",
        first_published: null,
      },
    ],
  })
  assert.deepEqual(listings, [
    {
      jobId: "5259160007",
      title: "Associate Quality Test Engineer",
      location: "Burlington, Massachusetts, United States",
      remote: false,
      url: "https://job-boards.greenhouse.io/10beauty/jobs/5259160007",
      postedAt: "2026-10-08T14:10:24.000Z",
    },
    {
      jobId: "7300001",
      title: "Senior Software Engineer, Payments",
      location: "United States",
      remote: true,
      url: "https://careers.airbnb.com/positions/7300001",
      postedAt: "2026-10-20T16:00:00.000Z",
    },
  ])
})

test("Lever listings read every location, the workplace type, and a millisecond timestamp", () => {
  const listings = atsApis.lever.parse([
    {
      id: "e155aa0e-6327-49d4-b601-854174cad3ba",
      text: "Senior DevOps Engineer",
      categories: {
        commitment: "Full Time Exempt",
        location: "US, Remote",
        allLocations: ["US, Remote"],
      },
      createdAt: 1792170792681,
      workplaceType: "remote",
      hostedUrl:
        "https://jobs.lever.co/15five/e155aa0e-6327-49d4-b601-854174cad3ba",
    },
    {
      id: "a1",
      text: "Account Executive",
      categories: { location: "London", allLocations: ["London", "Dublin"] },
      createdAt: 1792000000000,
      workplaceType: "on-site",
      hostedUrl: "https://jobs.lever.co/acme/a1",
    },
    { id: "broken", text: "", hostedUrl: "https://jobs.lever.co/acme/broken" },
  ])
  assert.deepEqual(listings, [
    {
      jobId: "e155aa0e-6327-49d4-b601-854174cad3ba",
      title: "Senior DevOps Engineer",
      location: "US, Remote",
      remote: true,
      url: "https://jobs.lever.co/15five/e155aa0e-6327-49d4-b601-854174cad3ba",
      postedAt: new Date(1792170792681).toISOString(),
    },
    {
      jobId: "a1",
      title: "Account Executive",
      location: "London, Dublin",
      remote: false,
      url: "https://jobs.lever.co/acme/a1",
      postedAt: new Date(1792000000000).toISOString(),
    },
  ])
})

test("Ashby listings skip unlisted jobs and join secondary locations", () => {
  const listings = atsApis.ashby.parse({
    apiVersion: "1",
    jobs: [
      {
        id: "c6510c38-a082-4d6b-8872-4645071543f3",
        title: "Senior Product Manager, Trading",
        location: "Remote",
        secondaryLocations: [],
        publishedAt: "2026-08-24T22:36:09.456+00:00",
        isListed: true,
        isRemote: true,
        workplaceType: "Remote",
        jobUrl:
          "https://jobs.ashbyhq.com/0x/c6510c38-a082-4d6b-8872-4645071543f3",
        descriptionPlain: "COMPANY\nAt 0x, our mission is...",
      },
      {
        id: "b2",
        title: "Design Engineer",
        location: "New York",
        secondaryLocations: [{ location: "San Francisco" }],
        publishedAt: "2026-10-01T00:00:00.000+00:00",
        isListed: true,
        isRemote: false,
        workplaceType: "OnSite",
        jobUrl: "https://jobs.ashbyhq.com/acme/b2",
      },
      {
        id: "hidden",
        title: "Internal",
        isListed: false,
        jobUrl: "https://jobs.ashbyhq.com/acme/hidden",
      },
    ],
  })
  assert.deepEqual(listings, [
    {
      jobId: "c6510c38-a082-4d6b-8872-4645071543f3",
      title: "Senior Product Manager, Trading",
      location: "Remote",
      remote: true,
      url: "https://jobs.ashbyhq.com/0x/c6510c38-a082-4d6b-8872-4645071543f3",
      postedAt: "2026-08-24T22:36:09.456Z",
    },
    {
      jobId: "b2",
      title: "Design Engineer",
      location: "New York, San Francisco",
      remote: false,
      url: "https://jobs.ashbyhq.com/acme/b2",
      postedAt: "2026-10-01T00:00:00.000Z",
    },
  ])
})

const row = (id, location, postedAt, remote = true) => ({
  id,
  location,
  remote,
  posted_at: postedAt,
})
const pune = {
  country: "india",
  places: ["india", "pune"],
  regions: ["asia", "apac"],
}

test("Company postings open to the candidate are described before newer ones of unknown reach", () => {
  const rows = [
    row("new-unclear", "Remote", "2026-10-29T00:00:00Z"),
    row("old-asia", "Remote (Asia)", "2026-06-01T00:00:00Z"),
    row("mid-world", "Remote - Worldwide", "2026-09-01T00:00:00Z"),
    row("us-only", "Remote, United States", "2026-10-30T00:00:00Z"),
    row("onsite", "Berlin", "2026-10-30T00:00:00Z", false),
  ]
  const kept = toDescribe(rows, { location: "", onlyEligible: true }, pune)
  assert.deepEqual(
    kept.map((r) => r.id),
    ["mid-world", "old-asia", "new-unclear"]
  )
})

test("Company postings in the candidate's country come first, for a home anywhere", () => {
  const rows = [
    row("new-unclear", "Remote", "2026-10-29T00:00:00Z"),
    row("old-home", "Hamburg, Germany", "2026-06-01T00:00:00Z", false),
    row("mid-europe", "Remote - Europe", "2026-09-01T00:00:00Z"),
    row("india-only", "Remote (India)", "2026-10-30T00:00:00Z"),
  ]
  const berlin = homeFrom({ location: "Berlin, Germany" }, { locations: [] })
  assert.deepEqual(
    toDescribe(rows, { location: "", onlyEligible: true }, berlin).map(
      (r) => r.id
    ),
    ["mid-europe", "old-home", "new-unclear"]
  )
})

test("Without a home, company postings are described newest first", () => {
  const rows = [
    row("old", "Remote (Asia)", "2026-06-01T00:00:00Z"),
    row("new", "Remote", "2026-10-29T00:00:00Z"),
  ]
  assert.deepEqual(
    toDescribe(rows, { location: "", onlyEligible: true }, null).map(
      (r) => r.id
    ),
    ["new", "old"]
  )
})

test("At most 150 company postings are described", () => {
  const rows = Array.from({ length: 200 }, (_, i) =>
    row(
      String(i),
      "Remote",
      `2026-10-${String((i % 28) + 1).padStart(2, "0")}T00:00:00Z`
    )
  )
  assert.equal(
    toDescribe(rows, { location: "", onlyEligible: false }, null).length,
    150
  )
})
