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

const months = new Set(
  "january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec".split(
    " ",
  ),
)

const notNames = new Set(["i", "i'm", "i've", "i'd", "i'll"])

const wordPattern =
  /[\p{L}\p{N}](?:(?:(?<=\d),(?=\d{3}(?!\d))|[\p{L}\p{N}+#.'’/&-])*[\p{L}\p{N}+#])?/gu
const amount = /^[$€£]?\d[\d,.]*(?:[kKmM]|%|\+|x)?$/

function digits(token: string) {
  const [, whole, suffix] = token.replace(/[$€£,%+x]/g, "").match(/^([\d.]+)([kKmM])?$/) ?? []
  if (!whole) return token.replace(/\D/g, "")
  const scale = suffix ? (suffix.toLowerCase() === "k" ? 1_000 : 1_000_000) : 1
  return String(Math.round(Number(whole) * scale))
}

const squash = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}+#]/gu, "")

type Detail = { shown: string; kind: "number" | "name" }

function details(statement: string): Detail[] {
  const text = statement.replace(/\[[A-Z_0-9]+\]/g, " ")
  const found: Detail[] = []
  for (const match of text.matchAll(wordPattern)) {
    const token = match[0]
    if (/^\d[\d.,/-]*\d$/.test(token) && /[/-]/.test(token)) {
      for (const part of token.split(/[/-]/)) found.push({ shown: part, kind: "number" })
      continue
    }
    if (amount.test(token)) {
      found.push({ shown: token, kind: "number" })
      continue
    }
    const lower = token.toLowerCase()
    if (notNames.has(lower) || months.has(lower)) continue
    const before = text.slice(0, match.index).trimEnd()
    const startsSentence = !before || /[.!?:;•\n-]$/.test(before)
    const unusual = /\d|[+#]/.test(token) || /\p{Lu}/u.test(token.slice(1))
    const capital = /^\p{Lu}/u.test(token)
    if (unusual || (capital && !startsSentence)) found.push({ shown: token, kind: "name" })
  }
  return found
}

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
      [...words].some((word) => word.length >= 3 && name.length >= 3 && name.startsWith(word))
    if (!known) missing.add(shown)
  }
  return [...missing]
}

const spaced = (text: string) => text.toLowerCase().replace(/\s+/g, " ").trim()

export const stated = (value: string, source: string) =>
  Boolean(value.trim()) && spaced(source).includes(spaced(value))
