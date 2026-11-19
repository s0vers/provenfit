import { z } from "zod"

export const entryKinds = ["summary", "skills", "role", "project", "education"] as const

export const entryHeader = z.object({
  kind: z.enum(entryKinds),
  title: z.string(),
  organisation: z.string(),
  place: z.string(),
  starts: z.string(),
  ends: z.string(),
  link: z.string(),
})
export type EntryHeader = z.infer<typeof entryHeader>
