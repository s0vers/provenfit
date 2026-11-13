import { z } from "zod"

import { jobsFoundBy, rankJobs, topMatches } from "@/lib/jobs/matches"
import { findSearch } from "@/lib/jobs/searches"

import { defineSkill } from "./define"
import { NoSuchSearch } from "./find-jobs"
import type { pickJobsResult } from "./results"

// Enough to choose from in a conversation. The Searches page will show them all.
const shown = 10

export const pickJobs = defineSkill({
  name: "pick_jobs",
  description:
    "Rank the postings a search has found by how close each is to the user's facts, and return the best ones. It asks no model, so it is free. Use it after find_jobs, or after the user's facts change.",
  input: z.object({ search: z.string().min(1) }),
  run: async ({ search: name }): Promise<z.infer<typeof pickJobsResult>> => {
    const search = await findSearch(name)
    if (!search) throw new NoSuchSearch(`There is no search called "${name}".`)
    await rankJobs(await jobsFoundBy(search.id))
    const matches = await topMatches(search.id, shown)
    return {
      kind: "pick_jobs",
      search: search.name,
      ranked: matches.some((match) => match.rank > 0),
      matches,
    }
  },
})
