import type {
  ClaimCheck,
  GeneratedDocs,
  KnowledgeBase,
  Profile,
  ResumeRole,
} from "@/lib/domain"
import { escapeRegExp } from "@/lib/text"

/**
 * The profile role a tailored entry describes today. A role with a chunk id resolves through that chunk's current
 * experienceIndex, and is gone when the chunk is retired; a row from before roleId existed falls back to its index.
 */
export function resumeRole(
  kb: KnowledgeBase,
  role: ResumeRole
): Profile["experience"][number] | undefined {
  if (!role.roleId) return kb.profile.experience[role.experienceIndex]
  const index = kb.chunks.find((c) => c.id === role.roleId)?.experienceIndex
  return index === undefined ? undefined : kb.profile.experience[index]
}

/**
 * The prose a reader would hold the candidate to: letter paragraphs, the summary, the headline, and rewritten
 * bullets.
 */
export function claimPassages(docs: GeneratedDocs, kb: KnowledgeBase) {
  const passages = docs.coverLetter.paragraphs.map((p, i) => ({
    location: `P${i + 1}`,
    text: p.text,
  }))
  passages.push({ location: "S", text: docs.resume.summary })
  if (docs.resume.headline)
    passages.push({ location: "H", text: docs.resume.headline })
  for (const role of docs.resume.experience) {
    const original = new Set(resumeRole(kb, role)?.bullets ?? [])
    role.bullets.forEach((b, i) => {
      if (!original.has(b.text))
        passages.push({
          location: `B${role.experienceIndex}.${i}`,
          text: b.text,
        })
    })
  }
  return passages
}

/** Resume passages written about the candidate rather than as them, which no model verdict is needed to spot. */
export function voiceSlips(
  docs: GeneratedDocs,
  kb: KnowledgeBase
): ClaimCheck["unsupported"] {
  // Name words match only capitalized, so "Will Grant" does not flag "who will own". Pronouns match in lower or
  // title case only, so the acronym HIS is not "his". Unicode edges let "José" match where \b would not.
  const names = kb.profile.name
    .split(/\s+/)
    .filter((w) => w.length > 2)
    .map(escapeRegExp)
  const pronouns = ["he", "him", "his", "she", "her", "hers"].flatMap((p) => [
    p,
    p[0].toUpperCase() + p.slice(1),
  ])
  const third = new RegExp(
    `(?<![\\p{L}\\p{N}])(${[...pronouns, ...names].join("|")})(?![\\p{L}\\p{N}])`,
    "u"
  )
  return claimPassages(docs, kb)
    .filter((p) => !p.location.startsWith("P"))
    .flatMap((p) => {
      const match = p.text.match(third)
      return match
        ? [
            {
              location: p.location,
              claim: match[0],
              reason:
                "Written in the third person. A resume uses implied first person, with no pronouns or name.",
            },
          ]
        : []
    })
}

const SPELLED = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
]
// A count, percentage, or amount: "3", "2,300+", "40%", "3x", "5k". Glued to letters, as in k3s or UI8, it is a name;
// after a dash or colon, as in 2026-10-24 or 9:30, it is part of a date or time.
const NUMBER =
  /(?<![\p{L}\p{N}#./:-])\d+(?:,\d{3})*(?:\.\d+)?(?:\+|%|x|k|K|M)?(?![\p{L}\p{N}])/gu
const SPELLED_COUNT = new RegExp(
  `(?<![\\p{L}-])(${SPELLED.slice(2).join("|")})(?:-\\p{L}+)?(?![\\p{L}])`,
  "giu"
)
const value = (raw: string) => String(Number(raw.replace(/[,+%xkKM]/g, "")))
const STOPWORDS = new Set([
  "the",
  "and",
  "with",
  "for",
  "from",
  "into",
  "across",
  "including",
  "using",
  "while",
  "that",
  "this",
])
// Stemmed, so a rewrite in another tense ("Sets", "mentored") still matches its source ("Set", "mentor").
const words = (text: string) =>
  new Set(
    (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])
      .filter((w) => w.length > 2 && !/^\d+$/.test(w) && !STOPWORDS.has(w))
      .map((w) => (w.length > 4 ? w.replace(/(?:ing|ed|es|s)$/, "") : w))
  )

/**
 * The numbers in a source line a reader would miss if a rewrite left them out. A year, an id such as PR #2428,
 * and a version such as Next.js 16 or React 19 (a number after a dotted, hyphenated, capitalized, or all-caps
 * name) are not, and neither is a number listed after one ("Next.js 14, 15 and 16"). Counts from two to twelve
 * may be spelled out. A list marker such as "(1)" is not a number.
 */
function metrics(line: string) {
  const found: { raw: string; value: string }[] = []
  let skippedEnd = -1
  for (const m of line.matchAll(NUMBER)) {
    const before = line.slice(0, m.index)
    const previous = before.match(/(\S+)\s+$/)?.[1] ?? ""
    const firstWord = /^[\s-]*$|[.!?;:]\s*$/.test(before.replace(/\S+\s+$/, ""))
    const listed =
      skippedEnd >= 0 &&
      /^\s*(?:,|,?\s*(?:and|or))\s*$/.test(line.slice(skippedEnd, m.index))
    const version =
      !/[,;:(]$/.test(previous) &&
      /\p{L}/u.test(previous) &&
      (/[.-]/.test(previous) ||
        /^\p{Lu}{2,}$/u.test(previous) ||
        (/^\p{Lu}/u.test(previous) && !firstWord))
    const marker = before.endsWith("(") && line[m.index + m[0].length] === ")"
    if (listed || version || marker || /^(19|20)\d\d$/.test(m[0])) {
      skippedEnd = m.index + m[0].length
      continue
    }
    const unit = line.slice(m.index + m[0].length).match(/^-\p{L}+/u)?.[0] ?? ""
    found.push({ raw: m[0] + unit, value: value(m[0]) })
  }
  // Spelled counts start at two: "one" is rarely a count ("one function holding a lock").
  for (const m of line.matchAll(SPELLED_COUNT)) {
    found.push({
      raw: m[0],
      value: String(SPELLED.indexOf(m[1].toLowerCase())),
    })
  }
  return found
}

/** Every number written in the text, in digits or spelled out, as comparable values. */
function written(text: string) {
  const values = new Set([...text.matchAll(NUMBER)].map((m) => value(m[0])))
  for (const w of text.toLowerCase().match(/\p{L}+/gu) ?? []) {
    const n = SPELLED.indexOf(w)
    if (n >= 0) values.add(String(n))
  }
  return values
}

/**
 * The sentence of a chunk a bullet rewrites: the one it shares the most words with, when that is a good part of
 * the sentence or most of the bullet, since a rewrite can keep half of a long sentence.
 */
function sourceLine(bullet: string, chunkText: string) {
  const mine = words(bullet)
  let best: { line: string; shared: number } | undefined
  const sentences = chunkText
    .split(/\n|(?<=[.!?])\s+(?=\p{Lu})/u)
    .map((l) => l.replace(/^\s*-\s*/, ""))
  for (const line of sentences) {
    const theirs = words(line)
    const shared = [...theirs].filter((w) => mine.has(w)).length
    if (
      shared >= 3 &&
      (shared >= 0.3 * theirs.size || shared >= 0.5 * mine.size) &&
      shared > (best?.shared ?? 0)
    )
      best = { line, shared }
  }
  return best?.line
}

/**
 * Rewritten bullets that leave out a number the line they rewrite states, such as a team size or a percentage.
 * A number counts as kept when any bullet of the same role still has it, in digits or spelled out, so one line
 * split across two bullets is not flagged.
 */
export function droppedNumbers(
  docs: GeneratedDocs,
  kb: KnowledgeBase
): ClaimCheck["unsupported"] {
  const chunks = new Map(kb.chunks.map((c) => [c.id, c]))
  return docs.resume.experience.flatMap((role) => {
    const original = new Set(resumeRole(kb, role)?.bullets ?? [])
    const kept = written(role.bullets.map((b) => b.text).join("\n"))
    return role.bullets.flatMap((b, i) => {
      if (original.has(b.text)) return []
      const source = chunks.get(b.citation) ?? chunks.get(role.roleId ?? "")
      const line = source && sourceLine(b.text, source.text)
      if (!line) return []
      return metrics(line)
        .filter((n) => !kept.has(n.value))
        .map((n) => ({
          location: `B${role.experienceIndex}.${i}`,
          claim: n.raw,
          reason: `Left out of the bullet. Its source says: "${line}"`,
        }))
    })
  })
}

// A confidential fact's title names the work when it reads as a proper name ("Beacon Desk"), not a description
// ("Support messenger for web and mobile (confidential)").
const isProperName = (title: string) =>
  !/[:(]/.test(title) &&
  title.trim().split(/\s+/).length <= 4 &&
  title
    .trim()
    .split(/\s+/)
    .every((w) => /^[\p{Lu}\p{N}]/u.test(w))
const REPOSITORY = /github\.com\/([\w.-]+\/[\w.-]+?)(?=[.,;:)]?(?:\s|$))/g
const DOMAIN =
  /\b[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|io|app|dev|net|org|ai|co)\b/g

/**
 * The names of work the profile marks confidential: the title of a fact that says it is confidential, and the
 * repositories and domains such a fact gives. The employer is never one, since the guidance lets it be named.
 */
export function confidentialNames(kb: KnowledgeBase) {
  const employers = new Set(
    kb.profile.experience.map((r) => r.company.toLowerCase())
  )
  const names = kb.chunks
    .filter(
      (c) =>
        c.kind !== "guidance" &&
        c.kind !== "history" &&
        /\bconfidential\b/i.test(`${c.title}\n${c.text}`)
    )
    .flatMap((c) => [
      ...(isProperName(c.title) ? [c.title.trim()] : []),
      ...[...c.text.matchAll(REPOSITORY)].map((m) => m[1]),
      ...(c.text.match(DOMAIN) ?? []).filter((d) => d !== "github.com"),
    ])
  return [...new Set(names)].filter((n) => !employers.has(n.toLowerCase()))
}

/** Whether a profile project is confidential work, which no document may print by name. */
export function isConfidentialProject(kb: KnowledgeBase) {
  const secret = new Set(confidentialNames(kb).map((n) => n.toLowerCase()))
  return (name: string) => secret.has(name.toLowerCase())
}

/** Passages that name confidential work, which the guidance asks to describe in general terms instead. */
export function confidentialSlips(
  docs: GeneratedDocs,
  kb: KnowledgeBase
): ClaimCheck["unsupported"] {
  const names = confidentialNames(kb).map((name) => ({
    name,
    // Spaces and hyphens are interchangeable, so "Beacon-Desk" and "beacon desk" still match.
    pattern: new RegExp(
      `(?<![\\p{L}\\p{N}])${name
        .split(/[\s-]+/)
        .map(escapeRegExp)
        .join("[\\s-]+")}(?![\\p{L}\\p{N}])`,
      "iu"
    ),
  }))
  return claimPassages(docs, kb).flatMap((p) =>
    names
      .filter(({ pattern }) => pattern.test(p.text))
      .map(({ name }) => ({
        location: p.location,
        claim: name,
        reason:
          "Names confidential work. Describe it in general terms, as the guidance asks.",
      }))
  )
}
