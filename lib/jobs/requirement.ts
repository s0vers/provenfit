import { z } from "zod"

// Shapes only, with no database code, so the components that draw a review can import this file.

/** A requirement is proven when a fact supports it, open when none does yet, missing when a fact rules it out. */
export const statuses = ["proven", "open", "missing"] as const
export type Status = (typeof statuses)[number]

export const requirement = z.object({
  text: z.string(),
  /** Whether the posting requires it or only prefers it. */
  must: z.boolean(),
  status: z.enum(statuses),
  reason: z.string(),
  /** The facts that prove it, each with the document it came from. Empty unless proven. */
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
