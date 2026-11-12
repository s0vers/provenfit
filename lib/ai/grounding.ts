// Checks that need no model: whether what a model wrote can be found in what it was given. A model that reads a
// document and returns statements about it may add a number, a tool or an employer the document never mentions.
// Those are the details a reader would check, and they can be checked here for nothing.

const numberWords: Record<string, string> = {
  zero: "0",
  one: "1",
  two: "2",
  three: "3",
  four: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  nine: "9",
  ten: "10",
  eleven: "11",
  twelve: "12",
  fifteen: "15",
  twenty: "20",
  thirty: "30",
  fifty: "50",
  hundred: "100",
}

// A date is often rewritten ("03/2021" as "March 2021"), which adds a month name the source never spelled. The
// year beside it is still checked.
const months = new Set(
  "january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec".split(
    " ",
  ),
)

// Capitalised words that are not names of anything.
const plain = new Set(["i", "i'm", "i've", "i'd", "i'll"])

const wordPattern = /[\p{L}\p{N}](?:[\p{L}\p{N}+#.'’/&-]*[\p{L}\p{N}+#])?/gu
const amount = /^[$€£]?\d[\d,.]*(?:[kKmM]|%|\+|x)?$/

/** A written number as plain digits: "10k" and "10,000" are the same amount. */
function digits(token: string) {
  const [, whole, suffix] = token.replace(/[$€£,%+x]/g, "").match(/^([\d.]+)([kKmM])?$/) ?? []
  if (!whole) return token.replace(/\D/g, "")
  const scale = suffix ? (suffix.toLowerCase() === "k" ? 1_000 : 1_000_000) : 1
  return String(Math.round(Number(whole) * scale))
}

const squash = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}+#]/gu, "")

type Detail = { shown: string; kind: "number" | "name" }

/** The numbers and names in a statement, which are what a source either states or does not. */
function details(statement: string): Detail[] {
  // A placeholder such as [EMAIL] stands for a contact detail and is not a claim.
  const text = statement.replace(/\[[A-Z_0-9]+\]/g, " ")
  const found: Detail[] = []
  for (const match of text.matchAll(wordPattern)) {
    const token = match[0]
    // A range or a date holds several numbers: "2021-2024", "03/2021".
    if (/^\d[\d.,/-]*\d$/.test(token) && /[/-]/.test(token)) {
      for (const part of token.split(/[/-]/)) found.push({ shown: part, kind: "number" })
      continue
    }
    if (amount.test(token)) {
      found.push({ shown: token, kind: "number" })
      continue
    }
    const lower = token.toLowerCase()
    if (plain.has(lower) || months.has(lower)) continue
    const before = text.slice(0, match.index).trimEnd()
    const startsSentence = !before || /[.!?:;•\n-]$/.test(before)
    const unusual = /\d|[+#]/.test(token) || /\p{Lu}/u.test(token.slice(1))
    const capital = /^\p{Lu}/u.test(token)
    // The first word of a sentence is capitalised whatever it is, so only an unusual one counts as a name.
    if (unusual || (capital && !startsSentence)) found.push({ shown: token, kind: "name" })
  }
  return found
}

/**
 * The numbers and names a statement gives that none of the sources state, in the statement's own spelling. An
 * empty answer means every checkable detail was found. Spelling is compared loosely ("Node.js" is "NodeJS",
 * "Sept" is "September", "three" is "3"), so what is reported is absent, not merely written differently.
 */
export function ungrounded(statement: string, sources: string[]): string[] {
  const source = sources.join("\n")
  const squashed = squash(source)
  const words = new Set([...source.matchAll(wordPattern)].map((match) => squash(match[0])))
  const amounts = new Set<string>()
  for (const match of source.matchAll(/[$€£]?\d[\d,]*(?:\.\d+)?[kKmM]?/g))
    amounts.add(digits(match[0]))
  for (const word of words) if (numberWords[word]) amounts.add(numberWords[word])

  const missing = new Set<string>()
  for (const { shown, kind } of details(statement)) {
    if (kind === "number") {
      if (!amounts.has(digits(shown))) missing.add(shown)
      continue
    }
    const name = squash(shown)
    const known =
      (name.length >= 3 && squashed.includes(name)) ||
      words.has(name) ||
      // "React" for "ReactJS", "API" for "APIs".
      [...words].some((word) => word.length >= 3 && name.length >= 3 && name.startsWith(word))
    if (!known) missing.add(shown)
  }
  return [...missing]
}

const spaced = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim()

/** Whether a short value, such as a job title, appears in the source as written, ignoring case and spacing. */
export const stated = (value: string, source: string) =>
  Boolean(value.trim()) && spaced(source).includes(spaced(value))
