import { z } from "zod"

export const statuses = ["proven", "open", "missing"] as const
export type Status = (typeof statuses)[number]

export const requirement = z.object({
  text: z.string(),
  must: z.boolean(),
  status: z.enum(statuses),
  reason: z.string(),
  evidence: z.array(
    z.object({
      factId: z.string(),
      text: z.string(),
      source: z.object({ name: z.string(), origin: z.string() }),
    }),
  ),
})
export type Requirement = z.infer<typeof requirement>

export const review = z.object({ summary: z.string(), requirements: z.array(requirement) })
export type Review = z.infer<typeof review>
