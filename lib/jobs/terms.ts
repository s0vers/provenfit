// Text is matched the way an applicant tracking system matches it: by words, not by meaning.
const plain = (text: string) =>
  ` ${text
    .toLowerCase()
    .replace(/\.js\b/g, "")
    .replace(/[^a-z0-9+#]+/g, " ")
    .trim()} `

/** Whether a term appears in a text as whole words, in any case, plural or not. */
export function mentions(text: string, term: string) {
  const haystack = plain(text)
  const needle = plain(term)
  if (!needle.trim()) return false
  return haystack.includes(needle) || haystack.includes(`${needle.trimEnd()}s `)
}
