import { z } from "zod"

import { PlainError } from "@/lib/ai/plain"
import { addMatches, rankJobs } from "@/lib/jobs/matches"
import { savePostings } from "@/lib/jobs/save"
import { findSearch, saveSearch } from "@/lib/jobs/searches"
import { getSetting } from "@/lib/settings"
import { searchSources, sourceIds } from "@/lib/jobs/sources"

import { defineSkill } from "./define"
import type { findJobsResult } from "./results"

export class NoSuchSearch extends PlainError {}

export const findJobs = defineSkill({
  name: "find_jobs",
  description:
    "Search the job boards for a named search and store what is found. Give the job titles to look for the first time a search is used, or to change them. Follow it with pick_jobs to see the best matches.",
  input: z.object({
    search: z.string().min(1).max(60),
    titles: z.array(z.string().min(1)).min(1).max(12).optional(),
    country: z.string().min(1).optional(),
  }),
  run: async ({ search: name, titles, country }): Promise<z.infer<typeof findJobsResult>> => {
    const [known, place] = await Promise.all([findSearch(name), getSetting("workPlace")])
    if (!known && !titles)
      throw new NoSuchSearch(
        `There is no search called "${name}". Give the job titles to start one.`,
      )
    const search = titles
      ? await saveSearch(name, {
          titles,
          sources: known?.criteria.sources ?? [...sourceIds],
          country: country ?? known?.criteria.country,
        })
      : known!

    const { postings, failed } = await searchSources(
      {
        titles: search.criteria.titles,
        country: search.criteria.country ?? place?.country,
        regions: place?.remoteRegions,
        anywhere: place?.remoteAnywhere,
      },
      search.criteria.sources,
    )
    const { saved, jobIds } = await savePostings(postings)
    await addMatches(search.id, jobIds)
    await rankJobs(jobIds)
    return {
      kind: "find_jobs",
      search: search.name,
      titles: search.criteria.titles,
      found: jobIds.length,
      fresh: saved,
      failed,
    }
  },
})
