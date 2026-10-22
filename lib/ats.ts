import "server-only"

import { extractText } from "unpdf"

import {
  AtsKeywordsSchema,
  type Application,
  type AtsKeyword,
  type AtsReport,
  type ChunkKind,
  type ClaimCheck,
  type GeneratedDocs,
  type JobPosting,
  type KnowledgeBase,
} from "@/lib/domain"
import { generateJson } from "@/lib/llm"
import { editResume } from "@/lib/match"
import { requirementsFor, type JobRequirements } from "@/lib/requirements"
import { renderResume } from "@/lib/pdf/documents"
import { store } from "@/lib/store"

const SYSTEM = `You list the keywords a keyword-matching ATS would screen a job posting for, in terms of the candidate.
Take only terms the posting states, in its own spelling. Skip benefits, perks, and company boilerplate.
Never take the company's own industry, product, customers, or features as a keyword: "a platform for property management companies" asks nothing of the candidate. A domain counts only when the posting asks for experience in it.
Each keyword is a short literal term of one to three words, as it would appear on a resume: a skill, tool, platform, certification, domain, or title. Never a descriptive phrase such as "production code experience" or "autonomous work"; a resume would not contain it word for word.
Work style, personality, years of experience, seniority, and employment type are not keywords ("generalist", "autonomous", "ownership", "mid-level", "full-time"), even when a must requirement states them; the fit review judges those.
The posting's job title is one keyword, of kind "title".
Importance follows REQUIREMENTS, the posting's stated requirements: "must" only for a term a must requirement names. A tool from the company's stack, a description of the work, or one of several areas the role may cover is "nice", unless a must requirement names it.
For each keyword, quote the posting's own words it comes from, copied exactly in the posting's language. Never translate the quote, even when the keyword itself is English.`

// Letters of every script count, so a Greek or German quote is compared, not reduced to nothing.
const squash = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}+#]/gu, "")

/**
 * Keywords per posting, extracted once and cached on the posting row. A job with no row is scored uncached.
 * A keyword whose quote is not in the posting is dropped: the model cannot score a resume against a term the
 * employer never wrote.
 */
export async function atsKeywordsFor(
  job: JobPosting,
  traceId?: string
): Promise<AtsKeyword[]> {
  const cached = await store.atsKeywords(job.id)
  if (cached?.every((k) => k.quote))
    return cached.filter(isScreenable).map(tightened)
  const requirements = (
    await requirementsFor([job], traceId).catch(
      () => new Map<string, JobRequirements>()
    )
  ).get(job.id)
  const stated =
    requirements?.requirements
      .map((r) => `- (${r.importance}) ${r.text}`)
      .join("\n") ?? "none extracted"
  const { value } = await generateJson(AtsKeywordsSchema, {
    purpose: "extract-ats-keywords",
    runId: traceId,
    system: SYSTEM,
    parts: [
      {
        type: "text",
        text: `REQUIREMENTS\n${stated}\n\nPOSTING\n${job.title} at ${job.company}\nLocation: ${job.location}\n${job.description.slice(0, 8000)}`,
      },
    ],
  })
  const posting = squash(`${job.title}\n${job.description}`)
  const keywords = value.keywords
    .filter(
      (k) =>
        isScreenable(k) && squash(k.quote) && posting.includes(squash(k.quote))
    )
    .map(tightened)
  // An empty list is cached too, so a posting with nothing to screen for is not re-read on every page open.
  await store.saveAtsKeywords(job.id, keywords)
  return keywords
}

const KEYWORD_POINTS = 85
const CHECK_POINTS = 15
const WEIGHT = { must: 2, nice: 1 } as const
/** Fewer non-space characters than this means the PDF's text layer is effectively empty. */
const MIN_READABLE_CHARS = 200
const HEADINGS = ["summary", "experience", "skills", "education"]
const NOT_EVIDENCE: ChunkKind[] = ["guidance", "history", "preferences"]
const DENIAL = /\b(never|not|no|without|lacks?|gaps?|hasn't|haven't|isn't)\b/i
const TITLE_NOISE = new Set([
  "senior",
  "sr",
  "junior",
  "jr",
  "mid",
  "level",
  "i",
  "ii",
  "iii",
  "iv",
  "remote",
  "and",
  "or",
  "of",
  "the",
  "for",
  "with",
  "a",
  "an",
  "in",
  "at",
  "to",
])

// Hyphens count as spaces, so "full-stack" matches "full stack"; every other dash becomes one.
const normalize = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[‐-―−-]/g, " ")
    .replace(/\s+/g, " ")
const isAlnum = (c: string | undefined) => c !== undefined && /[a-z0-9]/.test(c)

/** Text kept both as written and normalized: short terms are matched as written, everything else normalized. */
type Haystack = { raw: string; norm: string }
const haystack = (raw: string): Haystack => ({ raw, norm: normalize(raw) })

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
const SHORT = 2

/**
 * Whether `term` appears in `text` as a whole term. Guards apply only on alphanumeric edges, so C++, C#, .NET,
 * and CI/CD match where a \b would not. A space between any two characters is optional, so "fullstack",
 * "full stack", and "full-stack" all match, and a trailing plural "s" still counts.
 */
function has(text: Haystack, term: string) {
  // Loose matching makes "C" hit "C-level", "Go" hit "go-to-market", and "AI" hit "a i"; short terms match
  // exactly as written, with +, #, and & counted as part of a word so "C" never matches "C++" nor "R" "R&D".
  if (term.replace(/[^\p{L}\p{N}]/gu, "").length <= SHORT) {
    return new RegExp(
      `(?<![\\p{L}\\p{N}+#&])${escapeRegex(term.trim())}(?![\\p{L}\\p{N}+#&-])`,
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
  const body = chars.map(escapeRegex).join(" ?")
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

const mentions = (text: Haystack, k: AtsKeyword) =>
  [k.term, ...k.aliases].flatMap(forms).some((term) => has(text, term))

/** No resume holds "production code experience" word for word; the fit review judges experience. */
const isScreenable = (k: AtsKeyword) =>
  !/\bexperience\b/i.test(k.term) && k.term.trim().split(/\s+/).length <= 3

const words = (s: string) =>
  normalize(s)
    .trim()
    .split(" ")
    .map((w) => w.replace(/s$/, ""))
/**
 * An alias made only of words from its own term ("Workflows" for "Long-running workflows") is broader than the
 * term and matches things the posting never asked for; the model writes such aliases even when told not to.
 */
const tightened = (k: AtsKeyword): AtsKeyword => {
  const term = words(k.term)
  const broader = (alias: string) =>
    words(alias).length < term.length &&
    words(alias).every((w) => term.includes(w))
  return { ...k, aliases: k.aliases.filter((a) => !broader(a)) }
}

type Facts = {
  raw: string
  text: string
  pages: number
  kb: KnowledgeBase
  job: JobPosting
}
type Check = {
  id: string
  label: string
  test: (f: Facts) => { ok: boolean; detail: string }
}

const CHECKS: Check[] = [
  {
    id: "readable",
    label: "Readable text",
    test: ({ raw }) =>
      raw.replace(/\s/g, "").length >= MIN_READABLE_CHARS
        ? { ok: true, detail: "The PDF has a text layer an ATS can parse." }
        : { ok: false, detail: "An ATS could not read the text." },
  },
  {
    id: "contact",
    label: "Email and phone",
    test: ({ raw, kb: { profile } }) => {
      const digits = profile.phone.replace(/\D/g, "")
      // Compared with the text as written: normalizing turns the hyphen in "jane-doe@x.com" into a space.
      const problems = [
        !profile.email
          ? "Your profile has no email."
          : !raw.toLowerCase().includes(profile.email.toLowerCase()) &&
            "The email is not in the PDF text.",
        !digits
          ? "Your profile has no phone number."
          : !raw.replace(/\D/g, "").includes(digits) &&
            "The phone number is not in the PDF text.",
      ].filter((p) => typeof p === "string")
      return problems.length
        ? { ok: false, detail: problems.join(" ") }
        : { ok: true, detail: "Both appear in the text." }
    },
  },
  {
    id: "title",
    label: "Posting title",
    test: ({ raw, text, job }) => {
      // A parenthetical such as "(100% Remote)" describes the arrangement, not the role.
      const words = normalize(job.title.replace(/\([^)]*\)/g, " "))
        .split(/[\s,/|]+/)
        .filter(
          (w) =>
            /[a-z]/.test(w) &&
            w.length > 1 &&
            !TITLE_NOISE.has(w) &&
            !normalize(job.company).includes(w)
        )
      const absent = words.filter(
        (w) => !has({ raw: raw.toLowerCase(), norm: text }, w)
      )
      return absent.length
        ? { ok: false, detail: `Missing from the text: ${absent.join(", ")}.` }
        : { ok: true, detail: `"${job.title}" is covered by the text.` }
    },
  },
  {
    id: "headings",
    label: "Standard section headings",
    test: ({ raw }) => {
      const lines = raw.split("\n").map((l) => l.trim().toLowerCase())
      const absent = HEADINGS.filter(
        (h) => !lines.some((l) => l === h || l.startsWith(`${h} `))
      )
      if (!absent.length)
        return {
          ok: true,
          detail: "Summary, Experience, Skills, and Education are each found.",
        }
      const spaced = lines.find(
        (l) =>
          /^(\S ){3,}/.test(l) &&
          absent.some((h) => l.replace(/ /g, "").startsWith(h))
      )
      return {
        ok: false,
        detail: spaced
          ? `Headings read as spaced letters, like "${spaced.toUpperCase()}", so an ATS may not find the sections.`
          : `Not found: ${absent.join(", ")}.`,
      }
    },
  },
  {
    id: "one-page",
    label: "One page",
    test: ({ pages }) => ({
      ok: pages <= 1,
      detail: pages <= 1 ? "Fits on one page." : `Runs to ${pages} pages.`,
    }),
  },
]

/** Scores the resume PDF as it downloads: posting keywords found in its text, plus the parse checks. */
export async function scoreResume(
  kb: KnowledgeBase,
  application: Application
): Promise<AtsReport> {
  const [keywords, { buffer, pages }] = await Promise.all([
    atsKeywordsFor(application.job, application.runId),
    renderResume(kb.profile, application),
  ])
  if (!keywords.length)
    throw new Error("The posting names no keywords to score against.")
  const raw = await extractText(new Uint8Array(buffer), {
    mergePages: true,
  }).then(
    (r) => r.text,
    () => ""
  )
  const pdf = haystack(raw)
  const text = pdf.norm
  // Only career facts can back a keyword, as in the claim check: search rules and past applications are not
  // skills. A sentence that names a skill to deny it ("has never used Python") is a gap, not support.
  const profileText = haystack(
    [
      ...kb.chunks
        .filter((c) => !NOT_EVIDENCE.includes(c.kind))
        .flatMap((c) => `${c.title}\n${c.text}`.split(/(?<=[.!?;])\s+|\n/))
        .filter((sentence) => !DENIAL.test(sentence)),
      ...kb.profile.skills.flatMap((g) => g.items),
    ].join("\n")
  )

  const found = keywords.filter((k) => mentions(pdf, k))
  const absent = keywords.filter((k) => !found.includes(k))
  const weight = (ks: AtsKeyword[]) =>
    ks.reduce((sum, k) => sum + WEIGHT[k.importance], 0)
  const checks = CHECKS.map(({ id, label, test }) => ({
    id,
    label,
    ...test({ raw, text, pages, kb, job: application.job }),
  }))
  const passed = checks.filter((c) => c.ok).length
  const total = weight(keywords)
  const points = (ks: AtsKeyword[]) =>
    (KEYWORD_POINTS * weight(ks)) / total +
    (CHECK_POINTS * passed) / checks.length
  const missing = absent.map((k) => ({
    term: k.term,
    importance: k.importance,
    inProfile: mentions(profileText, k),
    points: (KEYWORD_POINTS * WEIGHT[k.importance]) / total,
    quote: k.quote,
  }))

  return {
    score: Math.round(points(found)),
    // What an honest resume could reach: every keyword the profile supports on the page, and no gap invented.
    ceiling: Math.round(
      points([...found, ...absent.filter((_, i) => missing[i].inProfile)])
    ),
    matched: found.map(({ term, importance, quote }) => ({
      term,
      importance,
      quote,
    })),
    missing,
    checks,
    scoredAt: new Date().toISOString(),
  }
}

const IMPROVE_ROUNDS = 3

/** Skills that are posting keywords go first, since a crowded page prints only the first ten or so. */
function keywordSkillsFirst(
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

/**
 * Works every keyword the profile supports into the resume at once. Each round tells the editor what must stay
 * as well as what to add, because an edit that only adds pushes other keywords off a one-page resume. Rounds
 * stop when nothing workable is left or the score stops rising, and the best round is kept; a round that adds
 * unsupported claims never wins.
 */
export async function improveForAts(
  kb: KnowledgeBase,
  application: Application
) {
  const keywords = await atsKeywordsFor(application.job, application.runId)
  // Scored fresh: a stored report may come from older keywords or an older profile, so it is not a fair baseline.
  const start = await scoreResume(kb, application)
  let best: {
    docs: GeneratedDocs
    ats: AtsReport
    claimCheck?: ClaimCheck
    note: string
  } = {
    docs: application.docs,
    ats: start,
    claimCheck: application.claimCheck,
    note: "",
  }
  for (let round = 0; round < IMPROVE_ROUNDS; round++) {
    const workable = best.ats.missing
      .filter((m) => m.inProfile)
      .map((m) => m.term)
    if (!workable.length) break
    const constraints = [
      `KEEP ON THE PAGE, every one of these already matches the posting: ${best.ats.matched.map((m) => m.term).join(", ")}`,
      `ADD where the profile supports them: ${workable.join(", ")}`,
      "Only about the first ten skills print, so list posting keywords first and drop skills the posting never mentions before dropping a keyword. A keyword may also go in the summary or headline, which always print.",
    ].join("\n")
    const edited = await editResume(
      kb,
      { ...application, docs: best.docs },
      `Work in these posting keywords: ${workable.join(", ")}`,
      constraints
    )
    const docs = keywordSkillsFirst(edited.docs, keywords)
    const ats = await scoreResume(kb, { ...application, docs })
    // Only the resume's passages count: the check also reads the letter, which Improve never touches, and a
    // model check flags a few different letter phrases from run to run.
    const unsupported = (c?: ClaimCheck) =>
      c?.unsupported.filter((u) => !u.location.startsWith("P")).length ?? 0
    // A round whose claim check failed is unchecked, not clean, so it can never win.
    if (
      !edited.claimCheck ||
      ats.score <= best.ats.score ||
      unsupported(edited.claimCheck) > unsupported(best.claimCheck)
    )
      break
    best = { docs, ats, claimCheck: edited.claimCheck, note: edited.note }
  }
  const note =
    best.ats.score > start.score
      ? `ATS score ${start.score} to ${best.ats.score}. ${best.note}`.trim()
      : "No change: no edit raised the score without unsupported claims."
  return { ...best, note, from: start.score }
}
