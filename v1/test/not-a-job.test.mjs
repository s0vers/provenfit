import assert from "node:assert/strict"
import { test } from "node:test"

const { isNotAJob, prepareJobs } = await import("@/lib/pipeline")

// The issue's posting, then the shapes the stored ATS titles take.
const notJobs = [
  "Backend, Frontend, and Fullstack Engineering Expression of Interest Form",
  "Join Our Talent Community",
  "Senior Front-end Engineer - Open Application",
  "Talent Pool - Lead Developer Java",
  "General Application - Engineering",
  "General Applications",
  "Spontaneous Application - Data Engineer",
  "Future Opportunities - Systems Engineer",
  "Don't see the role you're looking for? (Apply here!)",
  "Don’t See Your Role? Apply Here",
  "Software Engineer Interest Form",
  "Register your interest",
  "Join Our Talent Network - Senior Robotics Engineer",
]

const jobs = [
  "Full-Stack Engineer",
  "Senior Frontend Engineer (React)",
  "Data Platform Engineer, Data Pipelines",
  "Full Stack Engineer - Evergreen Posting",
  "Account Executive (Don't See Your City? Apply Here!)",
  "Join Our Team! On-Site General Manager",
  "Talent Acquisition Partner",
  "Open Source Engineer",
]

test("postings that collect applications for no open job are not jobs", () => {
  for (const title of notJobs) assert.equal(isNotAJob(title), true, title)
})

test("real roles stay, even near those words", () => {
  for (const title of jobs) assert.equal(isNotAJob(title), false, title)
})

test("prepareJobs leaves out the postings that are not jobs and counts them", () => {
  const posting = (id, title) => ({
    id,
    source: "remotive",
    title,
    company: `Company ${id}`,
    location: "Worldwide",
    remote: true,
    url: `https://example.com/jobs/${id}`,
    description: "Build and run the product with a small team. ".repeat(4),
    tags: [],
    salary: "",
    postedAt: "2026-10-20",
  })
  const criteria = { query: "", location: "", remoteOnly: false, onlyEligible: false }
  const { jobs: kept, nonJobs } = prepareJobs(
    [posting("1", "Full-Stack Engineer"), posting("2", notJobs[0]), posting("3", "Join Our Talent Community")],
    criteria,
    ["Full-Stack Engineer"],
    null
  )
  assert.deepEqual(
    kept.map((j) => j.id),
    ["1"]
  )
  assert.equal(nonJobs, 2)
})
