import type {
  AtsKeyword,
  AtsReport,
  GeneratedDocs,
  KnowledgeBase,
  ResumeSection,
} from "@/lib/domain"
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

const SECTION_HEADINGS: [RegExp, ResumeSection][] = [
  [/^(summary|profile)$/, "summary"],
  [/^skills$/, "skills"],
  [/^(work )?experience$/, "experience"],
  [/^projects$/, "projects"],
  [/^education\b/, "education"],
]

/** Splits a resume's text at its section headings. Text above the first heading is the name, headline, and contact. */
export function resumeSections(raw: string) {
  const sections: { section: ResumeSection; lines: string[] }[] = [
    { section: "header", lines: [] },
  ]
  for (const line of raw.split("\n")) {
    const heading = line.trim().toLowerCase()
    const section = SECTION_HEADINGS.find(([re]) => re.test(heading))?.[1]
    if (section) sections.push({ section, lines: [] })
    else sections.at(-1)!.lines.push(line)
  }
  return sections.map(({ section, lines }) => ({
    section,
    text: haystack(lines.join("\n")),
  }))
}

/** The sections a keyword appears in, in page order. */
export const sectionsWith = (
  sections: ReturnType<typeof resumeSections>,
  k: AtsKeyword
) => [
  ...new Set(sections.filter((s) => mentions(s.text, k)).map((s) => s.section)),
]

/**
 * A skill named in an experience bullet or a project reads as used; one only in the headline, summary, or skill
 * list reads as claimed. AI screeners such as Workday's HiredScore grade skills in that context.
 */
export const inWork = (sections: ResumeSection[]) =>
  sections.some((s) => s === "experience" || s === "projects")

/**
 * Where a fact could show a skill on the resume without moving the work somewhere it did not happen: under its
 * own role, under the role at the employer it names, or as the profile project it describes. A fact with none
 * of these has no honest place, and only experience and project facts describe work at all: a summary that
 * names the employer is not evidence of what was done there.
 */
export function workPlace(
  kb: Pick<KnowledgeBase, "profile" | "chunks">,
  chunkId: string
): { role: string } | { project: string } | undefined {
  const chunk = workFact(kb, chunkId)
  if (!chunk) return undefined
  const roles = kb.profile.experience
  const own =
    chunk.experienceIndex === undefined
      ? undefined
      : roles[chunk.experienceIndex]
  if (own) return { role: `${own.title} at ${own.company}` }
  const title = normalize(chunk.title)
  const project = kb.profile.projects.find((p) =>
    title.includes(normalize(p.name))
  )
  if (project) return { project: project.name }
  const atEmployer = employerRoles(kb, chunk).map((i) => roles[i])
  if (!atEmployer.length) return undefined
  return {
    role:
      atEmployer.length === 1
        ? `${atEmployer[0].title} at ${atEmployer[0].company}`
        : `a role at ${atEmployer[0].company}`,
  }
}

/** The roles a work fact belongs to, by index: its own, or else each role at the employer it names. */
export function rolesOf(
  kb: Pick<KnowledgeBase, "profile" | "chunks">,
  chunkId: string
): number[] {
  const chunk = workFact(kb, chunkId)
  if (!chunk) return []
  return chunk.experienceIndex !== undefined
    ? [chunk.experienceIndex]
    : employerRoles(kb, chunk)
}

const workFact = (kb: Pick<KnowledgeBase, "chunks">, chunkId: string) =>
  kb.chunks.find(
    (c) => c.id === chunkId && (c.kind === "experience" || c.kind === "project")
  )

/** The roles at the employer a fact names, by index in the experience list. */
const employerRoles = (
  kb: Pick<KnowledgeBase, "profile">,
  chunk: { title: string; text: string }
) => {
  const about = normalize(`${chunk.title}\n${chunk.text}`)
  return kb.profile.experience.flatMap((r, i) =>
    r.company && about.includes(normalize(r.company)) ? [i] : []
  )
}

/**
 * How far below what the profile supports a score must sit before Improve runs: the gap the writer eval counts as
 * Improve needed, about one must-have and one nice-to-have on a typical posting. Closer than that, the writer,
 * which drafts with the keywords up front, already got what an edit could.
 */
export const IMPROVE_GAP = 10

export const needsImprove = (ats: Pick<AtsReport, "score" | "ceiling">) =>
  ats.ceiling !== undefined && ats.ceiling - ats.score >= IMPROVE_GAP

/** Skills that are posting keywords go first, since a crowded page prints only the first ten or so. */
export function keywordSkillsFirst(
  docs: GeneratedDocs,
  keywords: AtsKeyword[]
): GeneratedDocs {
  const isKeyword = (skill: string) =>
    keywords.some((k) => mentions(haystack(skill), k))
  const skills = docs.resume.skills
  return {
    ...docs,
    resume: {
      ...docs.resume,
      skills: [
        ...skills.filter(isKeyword),
        ...skills.filter((s) => !isKeyword(s)),
      ],
    },
  }
}

/** Where a keyword first appears in a sentence, by its term or an alias, as the posting spells it. */
function spanIn(sentence: string, k: AtsKeyword) {
  for (const name of [k.term, ...k.aliases]) {
    const m = new RegExp(
      `(?<![\\p{L}\\p{N}])${escapeRegExp(name)}(?![\\p{L}\\p{N}])`,
      "iu"
    ).exec(sentence)
    if (m) return { k, start: m.index, end: m.index + m[0].length }
  }
  return undefined
}

// Between two items of one list: a comma, "or", ", or", or a slash.
const LIST_GAP = /^\s*(?:,|,?\s*or|\/)\s*$/i
const OR_GAP = /\bor\b|\//i

/** The keywords a posting's sentence offers as alternatives to `k`: "MySQL or MongoDB", "React, Vue, or Angular". */
function alternativesTo(k: AtsKeyword, keywords: AtsKeyword[]) {
  const spans = keywords
    .flatMap((other) => spanIn(k.quote, other) ?? [])
    .sort((a, b) => a.start - b.start)
    .filter((s, i, all) => i === 0 || s.start >= all[i - 1].end)
  let run = [spans[0]]
  let offersChoice = false
  for (const span of spans.slice(1)) {
    const gap = k.quote.slice(run.at(-1)!.end, span.start)
    if (LIST_GAP.test(gap)) {
      run.push(span)
      offersChoice ||= OR_GAP.test(gap)
      continue
    }
    if (run.some((s) => s.k === k)) break
    run = [span]
    offersChoice = false
  }
  return offersChoice && run.some((s) => s.k === k) ? run.map((s) => s.k) : [k]
}

/**
 * Keywords a posting offers as alternatives in one sentence become one requirement that either meets, so a
 * resume with MongoDB is not short of MySQL when the posting asks for "MySQL or MongoDB". The requirement is a
 * must when any side is. A keyword the posting also asks for in another sentence keeps that requirement too.
 */
export function eitherOr(keywords: AtsKeyword[]): AtsKeyword[] {
  const merged = new Map<string, AtsKeyword>()
  for (const k of keywords) {
    const options = alternativesTo(k, keywords)
    const terms = options.map((o) => o.term)
    const term =
      terms.length < 3
        ? terms.join(" or ")
        : `${terms.slice(0, -1).join(", ")}, or ${terms.at(-1)}`
    const seen = merged.get(term)
    merged.set(
      term,
      options.length === 1
        ? k
        : {
            ...(seen ?? k),
            term,
            aliases: [
              ...new Set(options.flatMap((o) => [o.term, ...o.aliases])),
            ],
            importance:
              seen?.importance === "must" ||
              options.some((o) => o.importance === "must")
                ? "must"
                : "nice",
          }
    )
  }
  return [...merged.values()]
}
