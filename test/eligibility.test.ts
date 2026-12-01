import { expect, test } from "vitest"

import { eligibility } from "@/lib/jobs/eligibility"
import type { WorkPlace } from "@/lib/settings/work-place"

const dhaka: WorkPlace = {
  city: "Dhaka",
  country: "Bangladesh",
  remoteAnywhere: true,
  remoteRegions: ["Asia", "APAC"],
  onsiteHome: true,
  abroadWithSponsorship: true,
}

const judge = (location: string, remote: boolean, description = "", place = dhaka) =>
  eligibility({ location, remote, description }, place, 6)

test("a job open where the user lives, anywhere, or in a region they chose can be applied to", () => {
  expect(judge("Bangladesh", true).verdict).toBe("can")
  expect(judge("Dhaka", false).verdict).toBe("can")
  expect(judge("Worldwide", true).verdict).toBe("can")
  expect(judge("Remote", true, "Location: This is a globally remote role.").verdict).toBe("can")
  expect(judge("London", false, "<p>Location: This is a Globally remote role</p>").verdict).toBe(
    "can",
  )
  expect(judge("APAC", true).verdict).toBe("can")
  expect(judge("Remote - Asia Pacific", true).verdict).toBe("can")
})

test("a job limited to other places can't be applied to, and says where", () => {
  expect(judge("United States", true)).toEqual({
    verdict: "cannot",
    reason: "Remote, United States only",
  })
  expect(judge("LATAM, Canada, USA", true)).toEqual({
    verdict: "cannot",
    reason: "Remote, LATAM, Canada, USA only",
  })
  expect(judge("Berlin", false, "Join our team in Berlin.")).toEqual({
    verdict: "cannot",
    reason: "In Berlin, with no visa sponsorship",
  })
  expect(
    judge("", true, "This is a remote role. Candidates must be located in the United States.")
      .verdict,
  ).toBe("cannot")
})

test("an onsite job abroad that sponsors a visa can be applied to, unless the user said no", () => {
  const offered = "We offer visa sponsorship and relocation assistance."
  expect(judge("Berlin", false, offered).verdict).toBe("can")
  expect(judge("Berlin", false, offered, { ...dhaka, abroadWithSponsorship: false }).verdict).toBe(
    "cannot",
  )
  expect(
    judge("London", false, "Relocation assistance will not be provided. No visa sponsorship.")
      .verdict,
  ).toBe("cannot")
})

test("a posting that does not say where is unclear, and so is one whose team works from anywhere", () => {
  expect(judge("", false)).toEqual({ verdict: "unclear", reason: null })
  expect(judge("Remote", true)).toEqual({ verdict: "unclear", reason: null })
  expect(
    judge("Ireland", true, "Our team works remotely from every corner of the world.").verdict,
  ).toBe("unclear")
})

test("a remote job only counts as anywhere when the user takes remote work from anywhere", () => {
  expect(judge("Worldwide", true, "", { ...dhaka, remoteAnywhere: false }).verdict).toBe("unclear")
  expect(judge("APAC", true, "", { ...dhaka, remoteRegions: [] }).verdict).toBe("cannot")
})

test("a place named with and stays one place, and anywhere said of the product's users opens nothing", () => {
  expect(judge("Bosnia and Herzegovina", true).reason).toBe("Remote, Bosnia and Herzegovina only")
  expect(
    judge(
      "Germany, Poland",
      true,
      "Medical Technicians will be able to organize their jobs from anywhere in the world.",
    ).verdict,
  ).toBe("cannot")
})

test("anywhere is read however a board writes it", () => {
  for (const location of [
    "Remote (Worldwide)",
    "Worldwide (Remote)",
    "100% Remote, Worldwide",
    "Fully Remote - Anywhere",
    "Anywhere in the world",
    "🌏 Worldwide",
    "Remote, Global",
  ])
    expect([location, judge(location, true).verdict]).toEqual([location, "can"])
  for (const location of ["100% Remote", "Fully Remote", "Remote 🌍", "Hybrid", "Remote / Hybrid"])
    expect([location, judge(location, false)]).toEqual([
      location,
      { verdict: "unclear", reason: null },
    ])
})

test("prose about working in a fast-paced place limits nothing", () => {
  expect(
    judge(
      "",
      true,
      "You must be able to work in a fast-paced environment with shifting priorities.",
    ).verdict,
  ).toBe("unclear")
})

test("a time zone is never a place limit, and a window that holds the user's is a yes", () => {
  expect(judge("Remote", true, "You will work in the CET time zone with the team.").verdict).toBe(
    "unclear",
  )
  expect(
    judge("Remote", true, "Candidates must overlap with UTC+5 to UTC+8 working hours.").verdict,
  ).toBe("can")
  expect(judge("Remote", true, "Working hours: GMT+6.").verdict).toBe("can")
})

test("a limit to one of the user's regions lets them apply", () => {
  expect(judge("Remote", true, "Candidates must be based in Asia.").verdict).toBe("can")
  expect(judge("Remote", true, "Candidates must be located in Bangladesh or India.").verdict).toBe(
    "can",
  )
})

test("a limit that names no place the rules know is unclear, and one that does says where", () => {
  expect(judge("Remote", true, "Candidates must be located in our hiring regions.").verdict).toBe(
    "unclear",
  )
  expect(judge("Remote", true, "Candidates must be located in the United States.")).toEqual({
    verdict: "cannot",
    reason: "Only for candidates located in the United States",
  })
})

test("visa sponsorship offered is enough, whatever is said of relocation", () => {
  expect(
    judge("Berlin", false, "Visa sponsorship is available. Relocation will not be provided.")
      .verdict,
  ).toBe("can")
})

test("anywhere within one place is that place, not anywhere", () => {
  expect(
    judge("Brazil", true, "Fully remote from anywhere in Brazil, on a freelance contract."),
  ).toEqual({
    verdict: "cannot",
    reason: "Remote, Brazil only",
  })
  expect(
    judge("USA", true, "Fully Remote Work: Work from anywhere in the United States.").verdict,
  ).toBe("cannot")
  expect(
    judge("Austria, Belgium", true, "Location: Berlin or Paris, or remote from anywhere in the EU.")
      .verdict,
  ).toBe("cannot")
  expect(judge("Ireland", true, "You can work from anywhere in the world.").verdict).toBe("unclear")
})

test("an office's label is not a place", () => {
  expect(judge("San Francisco (HQ), New York, Remote", true).reason).toBe(
    "Remote, San Francisco, New York only",
  )
})
