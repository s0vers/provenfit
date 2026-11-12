import { z } from "zod"

import { setStage } from "@/lib/applications"
import { stages } from "@/lib/applications/stages"
import { findJob } from "@/lib/jobs/review"
import { findSearch } from "@/lib/jobs/searches"

import { defineSkill } from "./define"
import { NoSuchSearch } from "./find-jobs"
import type { trackApplicationResult } from "./results"
import { NoSuchJob } from "./review-job"

export const trackApplication = defineSkill({
  name: "track_application",
  description:
    "Record where an application stands: applied, interview, offer or rejected. Use it when the user says they applied to a job or heard back about one. It asks no model.",
  input: z.object({ search: z.string().min(1), jobId: z.uuid(), stage: z.enum(stages) }),
  run: async ({ search: name, jobId, stage }): Promise<z.infer<typeof trackApplicationResult>> => {
    const search = await findSearch(name)
    if (!search) throw new NoSuchSearch(`There is no search called "${name}".`)
    const job = await findJob(jobId)
    if (!job) throw new NoSuchJob("That posting is not stored.")
    if (!(await setStage(search.id, job.id, stage)))
      throw new NoSuchJob(`That posting is not in the search "${search.name}".`)
    return { kind: "track_application", title: job.title, company: job.company, stage }
  },
})
