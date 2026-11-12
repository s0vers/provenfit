import { z } from "zod"

import { posting } from "@/lib/jobs/posting"
import { searchSources, sourceIds } from "@/lib/jobs/sources"

import { defineTool } from "./define"

export const searchJobs = defineTool({
  name: "search_jobs",
  description:
    "Search job boards for open postings whose title matches any of the given job titles. Returns the postings found and names any board that failed.",
  input: z.object({
    titles: z.array(z.string().min(1)).min(1).max(12),
    sources: z.array(z.enum(sourceIds)).min(1).optional(),
    country: z.string().min(1).optional(),
  }),
  output: z.object({
    postings: z.array(posting),
    failed: z.array(z.object({ source: z.enum(sourceIds), reason: z.string() })),
  }),
  run: ({ sources, ...query }) => searchSources(query, sources),
})
