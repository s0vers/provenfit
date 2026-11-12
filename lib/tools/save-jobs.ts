import { z } from "zod"

import { posting } from "@/lib/jobs/posting"
import { savePostings } from "@/lib/jobs/save"

import { defineTool } from "./define"

export const saveJobs = defineTool({
  name: "save_jobs",
  description:
    "Store job postings so they can be ranked and reviewed. A posting already stored is skipped, and the result says how many were new.",
  input: z.object({ postings: z.array(posting) }),
  output: z.object({ saved: z.number(), alreadySeen: z.number() }),
  run: ({ postings }) => savePostings(postings),
})
