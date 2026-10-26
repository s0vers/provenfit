import type { AtsKeyword } from "@/lib/domain"
import { escapeRegExp } from "@/lib/text"

/** A sentence that names a skill to deny it ("has never used Python") is a gap, not support. */
export const DENIAL =
  /\b(never|not|no|without|lacks?|gaps?|hasn't|haven't|isn't)\b/i

// Hyphens count as spaces, so "full-stack" matches "full stack"; every other dash becomes one.
export const normalize = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[‐-―−-]/g, " ")
    .replace(/\s+/g, " ")
const isAlnum = (c: string | undefined) => c !== undefined && /[a-z0-9]/.test(c)

/** Text kept both as written and normalized: short terms are matched as written, everything else normalized. */
export type Haystack = { raw: string; norm: string }
export const haystack = (raw: string): Haystack => ({
  raw,
  norm: normalize(raw),
})

const SHORT = 2

/**
 * Whether `term` appears in `text` as a whole term. Guards apply only on alphanumeric edges, so C++, C#, .NET,
 * and CI/CD match where a \b would not. A space between any two characters is optional, so "fullstack",
 * "full stack", and "full-stack" all match, and a trailing plural "s" still counts.
 */
export function has(text: Haystack, term: string) {
  // Loose matching makes "C" hit "C-level", "Go" hit "go-to-market", and "AI" hit "a i"; short terms match
  // exactly as written, with +, #, and & counted as part of a word so "C" never matches "C++" nor "R" "R&D".
  if (term.replace(/[^\p{L}\p{N}]/gu, "").length <= SHORT) {
    return new RegExp(
      `(?<![\\p{L}\\p{N}+#&])${escapeRegExp(term.trim())}(?![\\p{L}\\p{N}+#&-])`,
      "u"
    ).test(text.raw)
  }
  // The optional "s" below covers both directions: "AI agents" matches "AI agent-driven" and the reverse. A
  // word ending in "ss", such as Sass, keeps its last letter, so it never shrinks into a different word.
  const chars = [
    ...normalize(term)
      .replace(/ /g, "")
      .replace(/(?<=[a-z]{3})(?<!s)s$/, ""),
  ]
  if (!chars.length) return false
  const body = chars.map(escapeRegExp).join(" ?")
  const start = isAlnum(chars[0]) ? "(?<![a-z0-9])" : ""
  const end = isAlnum(chars.at(-1)) ? "s?(?![a-z0-9])" : ""
  return new RegExp(`${start}${body}${end}`).test(text.norm)
}

/** A resume says "full-stack developer" where a posting says "full-stack development"; both name the same work. */
const ROLE_FORMS: [RegExp, string][] = [
  [/development$/i, "developer"],
  [/developer$/i, "development"],
  [/engineering$/i, "engineer"],
  [/engineer$/i, "engineering"],
]
const forms = (term: string) => [
  term,
  ...ROLE_FORMS.filter(([end]) => end.test(term)).map(([end, to]) =>
    term.replace(end, to)
  ),
]

export const mentions = (text: Haystack, k: AtsKeyword) =>
  [k.term, ...k.aliases].flatMap(forms).some((term) => has(text, term))

/**
 * No resume holds "production code experience" or "problem-solving" as a screened term; the fit review judges
 * experience and work style. The model labels work style "soft" even when told to leave it out. The posting
 * title has its own check, which reads it word by word.
 */
export const isScreenable = (k: AtsKeyword) =>
  k.kind !== "soft" &&
  k.kind !== "title" &&
  !/\bexperience\b/i.test(k.term) &&
  k.term.trim().split(/\s+/).length <= 3

// Letters of every script count, so a Greek or German quote is compared, not reduced to nothing.
const squash = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}+#]/gu, "")

/**
 * The keyword with a quote the posting itself wrote, or null when the posting never names the term. The model
 * often quotes the extracted requirements, which reword the posting, so the posting's own sentence that names
 * the term replaces such a quote.
 */
export function quotedFrom(posting: string, k: AtsKeyword): AtsKeyword | null {
  if (squash(k.quote) && squash(posting).includes(squash(k.quote))) return k
  const sentence = posting
    .split(/\n|(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .find((s) => mentions(haystack(s), k))
  return sentence ? { ...k, quote: sentence } : null
}

const words = (s: string) =>
  normalize(s)
    .trim()
    .split(" ")
    .map((w) => w.replace(/s$/, ""))

/**
 * An alias made only of words from its own term ("Workflows" for "Long-running workflows") is broader than the
 * term and matches things the posting never asked for; the model writes such aliases even when told not to.
 */
export const tightened = (k: AtsKeyword): AtsKeyword => {
  const term = words(k.term)
  const broader = (alias: string) =>
    words(alias).length < term.length &&
    words(alias).every((w) => term.includes(w))
  return { ...k, aliases: k.aliases.filter((a) => !broader(a)) }
}
