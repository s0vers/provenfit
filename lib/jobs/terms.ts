const plain = (text: string) =>
  ` ${text
    .toLowerCase()
    .replace(/\.js\b/g, "")
    .replace(/([a-z0-9]{2,})js\b/g, "$1")
    .replace(/[^a-z0-9+#]+/g, " ")
    .trim()} `

export function mentions(text: string, term: string) {
  const haystack = plain(text)
  const needle = plain(term)
  if (!needle.trim()) return false
  return haystack.includes(needle) || haystack.includes(`${needle.trimEnd()}s `)
}
