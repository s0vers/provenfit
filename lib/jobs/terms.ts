const plain = (text: string) =>
  ` ${text
    .toLowerCase()
    .replace(/\.js\b/g, "")
    .replace(/([a-z0-9]{2,})js\b/g, "$1")
    .replace(/[^a-z0-9+#]+/g, " ")
    .trim()} `

export type Prepared = {
  text: string
  spaced: string
  words: () => Set<string>
  lower: () => string
}

export function prepare(text: string): Prepared {
  const spaced = plain(text)
  let words: Set<string> | undefined
  let lower: string | undefined
  return {
    text,
    spaced,
    words: () => (words ??= new Set(spaced.trim().split(" "))),
    lower: () => (lower ??= text.toLowerCase()),
  }
}

export function finder(term: string): (prepared: Prepared) => boolean {
  const needle = plain(term).trim()
  if (!needle) return () => false
  if (!needle.includes(" "))
    return (prepared) => prepared.words().has(needle) || prepared.words().has(`${needle}s`)
  const first = needle.slice(0, needle.indexOf(" "))
  const whole = ` ${needle} `
  const plural = ` ${needle}s `
  return (prepared) =>
    prepared.words().has(first) &&
    (prepared.spaced.includes(whole) || prepared.spaced.includes(plural))
}

export function mentioner(text: string) {
  const prepared = prepare(text)
  return (term: string) => finder(term)(prepared)
}

export const mentions = (text: string, term: string) => mentioner(text)(term)
