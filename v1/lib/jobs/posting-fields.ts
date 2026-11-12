/** A posting as a board API or a page's JSON-LD states it. A field the source does not state is an empty string. */
export type PostingFields = {
  title: string
  company: string
  location: string
  remote: boolean
  salary: string
  postedAt: string
  description: string
}

/** Shorter than this, a description is a teaser or a page shell, not the posting. */
export const MIN_DESCRIPTION = 300

/** Dates are kept as ISO strings, as search postings keep them; one that does not parse is dropped. */
export const isoDate = (value: string | undefined) => {
  const date = new Date(value ?? "")
  return value && !Number.isNaN(date.getTime()) ? date.toISOString() : ""
}

export const mentionsRemote = (location: string) => /\bremote\b/i.test(location)

/** A posting that states all of these needs no extraction model to read it. */
export const isComplete = (p: PostingFields) =>
  Boolean(
    p.title &&
    p.company &&
    p.location &&
    p.description.length >= MIN_DESCRIPTION
  )

/** The fields as text for the extraction model, when some are missing. */
export const postingText = (p: PostingFields) =>
  [
    p.title,
    p.company && `Company: ${p.company}`,
    p.location && `Location: ${p.location}`,
    p.salary && `Salary: ${p.salary}`,
    p.description,
  ]
    .filter(Boolean)
    .join("\n")
