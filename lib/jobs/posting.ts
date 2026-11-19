import { z } from "zod"

export const postingFields = z.object({
  title: z.string(),
  company: z.string(),
  location: z.string(),
  remote: z.boolean(),
  salary: z.string(),
  postedAt: z.string(),
  description: z.string(),
})
export type PostingFields = z.infer<typeof postingFields>

export const posting = postingFields.extend({
  source: z.string(),
  externalId: z.string(),
  url: z.string(),
  tags: z.array(z.string()),
})
export type Posting = z.infer<typeof posting>

const minDescription = 300

export const isoDate = (value: string | undefined) => {
  const date = new Date(value ?? "")
  return value && !Number.isNaN(date.getTime()) ? date.toISOString() : ""
}

export const mentionsRemote = (location: string) => /\bremote\b/i.test(location)

export const isComplete = (posting: PostingFields) =>
  Boolean(
    posting.title &&
    posting.company &&
    posting.location &&
    posting.description.length >= minDescription,
  )
