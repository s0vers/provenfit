import { z } from "zod"

// Shapes only, with no database code, so the cards that list a resume's entries can import this file.

export const entryKinds = ["summary", "skills", "role", "project", "education"] as const

/**
 * One part of the user's background as a resume shows it. `title` is the role, the project's name, the skill
 * group's label or the school; `organisation` the company, a project's tech line or a degree. Each field is
 * written as the document writes it, and is empty when it gives none.
 */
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
