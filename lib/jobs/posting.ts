import { z } from "zod"

/**
 * A posting as a board's API or a page states it: the one shape every source produces. A field the source does
 * not state is an empty string, so nothing downstream has to tell "missing" from "empty".
 */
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

/** A posting found by a search: its fields, plus where it came from and the board's own id for it. */
export const posting = postingFields.extend({
  source: z.string(),
  /** The board's id for the posting. With the source it tells a posting seen before from a new one. */
  externalId: z.string(),
  url: z.string(),
  tags: z.array(z.string()),
})
export type Posting = z.infer<typeof posting>

// Shorter than this, a description is a teaser or a page shell, not the posting.
const minDescription = 300

/** Dates are kept as ISO strings. One that does not parse is dropped. */
export const isoDate = (value: string | undefined) => {
  const date = new Date(value ?? "")
  return value && !Number.isNaN(date.getTime()) ? date.toISOString() : ""
}

export const mentionsRemote = (location: string) => /\bremote\b/i.test(location)

/** A posting that states all of these needs no model to read it. */
export const isComplete = (posting: PostingFields) =>
  Boolean(
    posting.title &&
    posting.company &&
    posting.location &&
    posting.description.length >= minDescription,
  )
