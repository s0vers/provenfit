import { z } from "zod"

import { setStage } from "@/lib/applications"
import { stages } from "@/lib/applications/stages"
import { findJob } from "@/lib/jobs/job"

import { defineSkill } from "./define"
import type { trackApplicationResult } from "./results"
import { NoSuchJob } from "./review-job"

export const trackApplication = defineSkill({
  name: "track_application",
  description: "Record where an application stands, when the user says they applied or heard back.",
  input: z.object({ jobId: z.uuid(), stage: z.enum(stages) }),
  run: async ({ jobId, stage }): Promise<z.infer<typeof trackApplicationResult>> => {
    const job = await findJob(jobId)
    if (!job) throw new NoSuchJob("That posting is not stored.")
    await setStage(job.id, stage)
    return { kind: "track_application", title: job.title, company: job.company, stage }
  },
})
