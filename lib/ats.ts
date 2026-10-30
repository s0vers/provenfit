import "server-only"

import { createHash } from "node:crypto"

import { extractText } from "unpdf"
import { z } from "zod"

import {
  type Application,
  type AtsKeyword,
  type AtsReport,
  type ChunkKind,
  type ClaimCheck,
  type GeneratedDocs,
  type JobPosting,
  type KnowledgeBase,
} from "@/lib/domain"
import {
  DENIAL,
  eitherOr,
  has,
  haystack,
  IMPROVE_GAP,
  inWork,
  isScreenable,
  keywordSkillsFirst,
  mentions,
  needsImprove,
  normalize,
  resumeSections,
  sectionsWith,
  workPlace,
} from "@/lib/ats-keywords"
import { query } from "@/lib/db"
import { checkClaims } from "@/lib/claims"
import { chunkTag, knowledgeBlock } from "@/lib/knowledge"
import { generateJson } from "@/lib/llm"
import { postingKeywords } from "@/lib/requirements"
import { resumeRole } from "@/lib/passages"
import { renderResume } from "@/lib/pdf/documents"
import { onePageLadder } from "@/lib/pdf/fit"
import {
  applyEdits,
  droppedSummary,
  editedPlaces,
  keywordsLost,
  plural,
  type DroppedEdit,
} from "@/lib/resume-edits"
import { currentTask } from "@/lib/tasks/context"

/** Keywords per posting, read with its requirements and cached on the posting row. */
export const atsKeywordsFor = async (
  job: JobPosting,
  traceId?: string
): Promise<AtsKeyword[]> =>
  eitherOr((await postingKeywords(job, traceId)).filter(isScreenable))

const SupportSchema = z.object({
  keywords: z.array(
    z.object({
      term: z.string().describe("The keyword exactly as listed"),
      evidence: z
        .string()
        .describe(
          "Id of the chunk that shows the candidate has it, or an empty string if none does"
        ),
    })
  ),
})

const SUPPORT_SYSTEM = `You decide which posting keywords a candidate's career facts show, when the facts name the work in other words.
A keyword is shown only when one chunk states it or plainly shows the work it names: Jest or Vitest is unit testing, a GitHub Actions pipeline is CI/CD. Name that chunk; when several show it, name a role or project chunk over a skills list.
A related tool is not the keyword: React is not Angular, and PostgreSQL is not Oracle. A job title, seniority, or years of experience shows no particular skill. When in doubt, give an empty string.`

/**
 * The fact that shows each keyword the profile names in other words, such as Redux Toolkit for state management.
 * A word match cannot see these, so a model reads the facts. Whether they show a term does not depend on the
 * posting, so each answer is stored by normalized term and a hash of the facts and instructions the model read,
 * and a posting asks only about terms with no answer yet. The quote goes along as context but is not part of the
 * key: a term is a literal resume word, and the score matches it the same way whatever the quote says. A check
 * that fails stores nothing and supports nothing, as does a cited id that is not an evidence fact.
 */
export async function supportFor(
  kb: KnowledgeBase,
  keywords: AtsKeyword[],
  runId?: string
): Promise<Map<string, string>> {
  if (!keywords.length) return new Map()
  const evidence = kb.chunks.filter((c) => !NOT_EVIDENCE.includes(c.kind))
  // The facts come first and in the store's fixed order, so they are the same for every posting and stay cached.
  const context = `FACTS\n${evidence.map(chunkTag).join("\n")}`
  const facts = createHash("sha256")
    .update(`${SUPPORT_SYSTEM}\n${context}`)
    .digest("hex")
    .slice(0, 32)
  const known = new Set(evidence.map((c) => c.id))
  const key = (term: string) => normalize(term).trim()
  const answers = new Map(
    (
      await query<{ term: string; evidence: string }>(
        "select term, evidence from ats_support where facts_hash = $1 and term = any($2)",
        [facts, keywords.map((k) => key(k.term))]
      ).catch((error: Error) => {
        console.warn(`Stored keyword support unread: ${error.message}`)
        return []
      })
    ).map((r) => [r.term, r.evidence])
  )
  const unasked = [
    ...new Map(
      keywords
        .filter((k) => !answers.has(key(k.term)))
        .map((k) => [key(k.term), k])
    ).values(),
  ]
  if (unasked.length) {
    const asked = new Set(unasked.map((k) => key(k.term)))
    const fresh = await generateJson(SupportSchema, {
      purpose: "support-ats-keywords",
      runId,
      context,
      system: SUPPORT_SYSTEM,
      parts: [
        {
          type: "text",
          text: `KEYWORDS\n${unasked.map((k) => `- ${k.term} (posting: "${k.quote}")`).join("\n")}`,
        },
      ],
    }).then(
      ({ value }) =>
        new Map(
          value.keywords
            .filter((k) => asked.has(key(k.term)))
            .map((k) => [key(k.term), k.evidence])
        ),
      (error: Error) => {
        console.warn(`Keyword support check skipped: ${error.message}`)
        return new Map<string, string>()
      }
    )
    // A term the answer left out is not stored, so the next posting asks again.
    if (fresh.size)
      await query(
        "insert into ats_support (facts_hash, term, evidence) select $1, * from unnest($2::text[], $3::text[]) on conflict do nothing",
        [facts, [...fresh.keys()], [...fresh.values()]]
      ).catch((error: Error) =>
        console.warn(`Keyword support not stored: ${error.message}`)
      )
    for (const [term, id] of fresh) answers.set(term, id)
  }
  return new Map(
    keywords.flatMap((k) => {
      const id = answers.get(key(k.term))
      return id && known.has(id) ? [[k.term, id] as const] : []
    })
  )
}

const KEYWORD_POINTS = 85
const CHECK_POINTS = 15
const WEIGHT = { must: 2, nice: 1 } as const
/** Fewer non-space characters than this means the PDF's text layer is effectively empty. */
const MIN_READABLE_CHARS = 200
const HEADINGS = ["summary", "experience", "skills", "education"]
const NOT_EVIDENCE: ChunkKind[] = ["guidance", "history", "preferences"]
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

/**
 * Scores the resume PDF as it downloads: posting keywords found in its text, plus the parse checks. With the
 * support a keyword plan already found for this posting, scoring makes no model call.
 */
export const scoreResume = (
  kb: KnowledgeBase,
  application: Application,
  support?: Map<string, string>
) => score(kb, application, support).then((s) => s.report)

// Only career facts can back a keyword, as in the claim check: search rules and past applications are not
// skills. A sentence that names a skill to deny it ("has never used Python") is a gap, not support.
function careerFacts(kb: KnowledgeBase) {
  const facts = kb.chunks
    .filter((c) => !NOT_EVIDENCE.includes(c.kind))
    .map((c) => ({
      id: c.id,
      text: haystack(
        `${c.title}\n${c.text}`
          .split(/(?<=[.!?;])\s+|\n/)
          .filter((sentence) => !DENIAL.test(sentence))
          .join("\n")
      ),
    }))
  const profileText = haystack(
    [
      ...facts.map((f) => f.text.raw),
      ...kb.profile.skills.flatMap((g) => g.items),
    ].join("\n")
  )
  return { facts, profileText }
}

export type KeywordPlan = {
  keywords: AtsKeyword[]
  /** supportFor's answers for every keyword the score could ask about, so scoring needs no call of its own. */
  support: Map<string, string>
  /** Each keyword, the work fact that shows it if one does, and whether the profile shows it anywhere. */
  shown: { keyword: AtsKeyword; work?: string; inProfile: boolean }[]
}

/**
 * The posting's keywords and what in the profile shows each, found before the writer drafts. A role or project
 * fact that names a keyword shows it; one the profile names only in other words, or a must-have no work fact
 * names, goes to supportFor, the same terms the score would ask about whatever the draft says.
 */
export async function keywordPlan(
  kb: KnowledgeBase,
  job: JobPosting,
  runId?: string
): Promise<KeywordPlan> {
  const keywords = await atsKeywordsFor(job, runId)
  const { facts, profileText } = careerFacts(kb)
  const placeable = (id?: string) => !!id && workPlace(kb, id) !== undefined
  const namedInWork = (k: AtsKeyword) =>
    facts.find((f) => placeable(f.id) && mentions(f.text, k))?.id
  const support = await supportFor(
    kb,
    keywords.filter(
      (k) =>
        !mentions(profileText, k) ||
        (k.importance === "must" && !namedInWork(k))
    ),
    runId
  )
  return {
    keywords,
    support,
    shown: keywords.map((k) => {
      const supported = support.get(k.term)
      const work =
        namedInWork(k) ?? (placeable(supported) ? supported : undefined)
      return {
        keyword: k,
        ...(work && { work }),
        inProfile: mentions(profileText, k) || !!supported,
      }
    }),
  }
}

/** The report, and how many bullets of each role fit on the page, which only an edit needs. */
async function score(
  kb: KnowledgeBase,
  application: Application,
  known?: Map<string, string>
): Promise<{ report: AtsReport; printedBullets: number }> {
  const task = currentTask()
  void task?.stage("score", "running", "Scoring the resume")
  const [keywords, { buffer, pages, level }] = await Promise.all([
    atsKeywordsFor(application.job, application.runId),
    renderResume(kb, application),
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
  const { facts, profileText } = careerFacts(kb)

  const found = keywords.filter((k) => mentions(pdf, k))
  const absent = keywords.filter((k) => !found.includes(k))
  const sections = resumeSections(raw)
  const where = new Map(found.map((k) => [k, sectionsWith(sections, k)]))
  // A must-have that only the headline, summary, or skills name is claimed, not shown. The fact that shows it in
  // work is what an edit can write into a bullet.
  const listed = found.filter(
    (k) => k.importance === "must" && !inWork(where.get(k)!)
  )
  const placeable = (id: string) => workPlace(kb, id) !== undefined
  const namedInWork = new Map(
    listed.flatMap((k) => {
      const fact = facts.find((f) => placeable(f.id) && mentions(f.text, k))
      return fact ? [[k, fact.id] as const] : []
    })
  )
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
  void task?.stage(
    "score",
    "running",
    "Matching the posting's keywords to your profile"
  )
  const support =
    known ??
    (await supportFor(
      kb,
      [
        ...absent.filter((k) => !mentions(profileText, k)),
        ...listed.filter((k) => !namedInWork.has(k)),
      ],
      application.runId
    ))
  const workFact = (k: AtsKeyword) => {
    const shown = namedInWork.get(k) ?? support.get(k.term)
    return shown && placeable(shown) ? shown : undefined
  }
  const missing = absent.map((k) => ({
    term: k.term,
    importance: k.importance,
    inProfile: mentions(profileText, k) || support.has(k.term),
    ...(support.has(k.term) && { support: support.get(k.term) }),
    points: (KEYWORD_POINTS * WEIGHT[k.importance]) / total,
    quote: k.quote,
  }))

  const report: AtsReport = {
    score: Math.round(points(found)),
    // What an honest resume could reach: every keyword the profile supports on the page, and no gap invented.
    ceiling: Math.round(
      points([...found, ...absent.filter((_, i) => missing[i].inProfile)])
    ),
    matched: found.map((k) => {
      const work = listed.includes(k) ? workFact(k) : undefined
      return {
        term: k.term,
        importance: k.importance,
        quote: k.quote,
        sections: where.get(k),
        ...(work && { work }),
      }
    }),
    missing,
    checks,
    scoredAt: new Date().toISOString(),
  }
  void task?.stage("score", "done", `ATS score ${report.score}`)
  return { report, printedBullets: onePageLadder[level].bullets }
}

const ImproveEditsSchema = z.object({
  edits: z.array(
    z.object({
      old: z
        .string()
        .describe(
          "Text copied exactly from one RESUME passage, long enough to appear only once"
        ),
      new: z.string().describe("What replaces it"),
    })
  ),
})

const IMPROVE_SYSTEM = `You make small edits to one candidate's tailored resume so that it names the posting keywords the candidate's facts show. The facts are the knowledge base chunks, each in a <chunk id="..."> tag.
Return each edit as old and new: old is copied character for character from one RESUME passage and is long enough to appear only once; new replaces it. Change a few words, not whole passages, and leave the rest as written. Never write passage labels, chunk ids, or brackets.
Write a keyword only where the facts show it: in a bullet whose cited chunk shows it, or in the summary or headline. Use the keyword's own words, not a paraphrase, as ordinary lowercase words in a plain sentence: "Set up unit testing with Jest for the billing service", never "Built Unit Testing". Keep every number and every posting keyword a passage already names.
Never invent employers, titles, dates, metrics, or skills, and never touch the name, contact details, or role titles. Bullets start with a verb in implied first person: no pronouns, never the candidate's name. The skills line [K] takes only skills from SKILLS, spelled exactly.
Chunks marked status="inferred", "stale", or "conflict" are unverified: never use them. Follow the guidance chunks: never name a client, product, or project they say to keep confidential.`

/** The resume as labeled passages, with only the bullets that print, and the keywords to write in. */
function improveBrief(
  kb: KnowledgeBase,
  report: AtsReport,
  resume: GeneratedDocs["resume"],
  printedBullets: number
) {
  const roles = resume.experience.flatMap((role) => {
    const place = resumeRole(kb, role)
    return role.bullets
      .slice(0, printedBullets)
      .map(
        (b, i) =>
          `[B${role.experienceIndex}.${i}] (${place ? `${place.title} at ${place.company}, ` : ""}cites ${b.citation}) ${b.text}`
      )
  })
  const add = report.missing
    .filter((m) => m.inProfile)
    .map((m) => {
      const place = m.support && workPlace(kb, m.support)
      return `- ${m.term}${m.support ? ` (shown by chunk ${m.support}; ${place ? placement(place) : "name it alongside what that chunk says"})` : ""}`
    })
  const show = report.matched.flatMap((m) =>
    m.work
      ? [
          `- ${m.term} (shown by chunk ${m.work}; ${placement(workPlace(kb, m.work))})`,
        ]
      : []
  )
  return [
    `SKILLS: ${kb.profile.skills.flatMap((g) => g.items).join(", ")}`,
    `RESUME\n[H] ${resume.headline}\n[S] ${resume.summary}\n${roles.join("\n")}\n[K] ${resume.skills.join(", ")}`,
    `ON THE PAGE, keep each: ${report.matched.map((m) => m.term).join(", ")}`,
    add.length && `ADD\n${add.join("\n")}`,
    show.length &&
      `SHOW IN A BULLET, must-haves only the headline, summary, or skills name now:\n${show.join("\n")}`,
  ]
    .filter(Boolean)
    .join("\n\n")
}

/**
 * One targeted pass, for a resume well below what its profile supports. The editor returns string edits, applied by
 * exact match, and each is kept or dropped on its own: one that removes a posting keyword, matches no text, or
 * writes a claim the profile does not support is dropped with its reason while the others stand. The claim check
 * gets only the resume, since Improve never touches the letter, and the stored verdicts answer for every passage
 * the edits left alone. The PDF is laid out once more, on the fit ladder, to score the result.
 */
export async function improveForAts(
  kb: KnowledgeBase,
  application: Application
) {
  const task = currentTask()
  const keywords = await atsKeywordsFor(application.job, application.runId)
  // Scored fresh: a stored report may come from older keywords or an older profile, so it is not a fair baseline.
  const { report: start, printedBullets } = await score(kb, application)
  const dropped: DroppedEdit[] = []
  const unchanged = (reason: string) => ({
    docs: application.docs,
    ats: start,
    claimCheck: application.claimCheck,
    note: `No change: ${reason}.`,
    changed: false,
  })
  if (!needsImprove(start))
    return unchanged(
      `the score is within ${IMPROVE_GAP} points of the best your profile supports`
    )

  void task?.stage(
    "edit",
    "running",
    `Editing in ${[...start.missing.filter((m) => m.inProfile), ...start.matched.filter((m) => m.work)].map((m) => m.term).join(", ")}`
  )
  const { value } = await generateJson(ImproveEditsSchema, {
    purpose: "improve-ats",
    runId: application.runId,
    context: knowledgeBlock(kb),
    system: IMPROVE_SYSTEM,
    parts: [
      {
        type: "text",
        text: improveBrief(kb, start, application.docs.resume, printedBullets),
      },
    ],
  })
  // An edit that rewords a keyword away costs the score what it gains, so it is dropped before anything is checked.
  const kept = value.edits.filter((edit) => {
    const lost = keywordsLost(edit, keywords)
    if (lost.length)
      dropped.push({
        ...edit,
        reason: `drops ${lost.map((k) => k.term).join(", ")}`,
      })
    return !lost.length
  })
  const first = applyEdits(kb, application.docs.resume, kept)
  dropped.push(...first.dropped)
  void task?.stage(
    "edit",
    first.applied.length ? "done" : "failed",
    `${first.applied.length} of ${plural(value.edits.length, "edit")} apply`
  )
  if (!first.applied.length)
    return unchanged(
      dropped.length
        ? `no edit applied. ${droppedSummary(dropped)}`
        : "the editor found nothing to change"
    )

  void task?.stage("check", "running", "Checking the edited lines")
  const prior = application.claimCheck
  const check = await checkClaims(
    kb,
    {
      ...application.docs,
      resume: first.resume,
      // Without an earlier check the letter has none, so it is checked too.
      ...(prior && {
        coverLetter: { ...application.docs.coverLetter, paragraphs: [] },
      }),
    },
    application.runId
  ).catch((error: Error) => {
    console.warn(`Improve's claim check failed: ${error.message}`)
    return undefined
  })
  if (!check) {
    void task?.stage("check", "failed", "The claim check could not run")
    return unchanged("the claim check could not run")
  }
  // A flagged passage goes back to how it read, so every edit in it is dropped and the rest stand.
  const edited = new Set(first.applied.map((e) => e.location))
  const flags = new Map<string, string>()
  for (const u of check.unsupported)
    if (edited.has(u.location) && !flags.has(u.location))
      flags.set(u.location, `failed the claim check: ${u.reason}`)
  const final = flags.size
    ? applyEdits(
        kb,
        application.docs.resume,
        first.applied.filter((e) => !flags.has(e.location))
      )
    : first
  for (const e of first.applied) {
    const flag = flags.get(e.location)
    if (flag) dropped.push({ old: e.old, new: e.new, reason: flag })
  }
  if (flags.size) dropped.push(...final.dropped)
  const flaggedEdits = first.applied.length - final.applied.length
  void task?.stage(
    "check",
    "done",
    flaggedEdits
      ? `Dropped ${plural(flaggedEdits, "edit")} the profile does not support`
      : "Every edit is supported"
  )
  if (!final.applied.length)
    return unchanged(`every edit was dropped. ${droppedSummary(dropped)}`)
  // Passages put back read as they did, so the earlier check answers for them, and for the letter.
  const claimCheck: ClaimCheck = {
    checkedAt: check.checkedAt,
    model: check.model || prior?.model || "",
    unsupported: [
      ...check.unsupported.filter((u) => !flags.has(u.location)),
      ...(prior?.unsupported ?? []).filter(
        (u) => flags.has(u.location) || u.location.startsWith("P")
      ),
    ],
  }

  const docs = keywordSkillsFirst(
    { ...application.docs, resume: final.resume },
    keywords
  )
  const { report: ats } = await score(kb, { ...application, docs })
  if (ats.score < start.score)
    return unchanged(`the edits pushed keywords off the page (${ats.score})`)
  if (ats.score === start.score && mustsInWork(ats) <= mustsInWork(start))
    return unchanged("the edits put no keyword on the printed page")
  const added = ats.matched.filter(
    (m) => !start.matched.some((n) => n.term === m.term)
  ).length
  // Must-haves that were only listed and now sit in a bullet; one the edits added is counted above.
  const shown = ats.matched.filter(
    (m) =>
      m.importance === "must" &&
      m.sections &&
      inWork(m.sections) &&
      start.matched.some(
        (n) => n.term === m.term && !(n.sections && inWork(n.sections))
      )
  ).length
  const note = [
    added &&
      `Added ${plural(added, "keyword")} in ${editedPlaces(final.applied)}.`,
    shown > 0 &&
      `${plural(shown, "more must-have", "more must-haves")} in your experience.`,
    `ATS score ${start.score} to ${ats.score}.`,
    dropped.length &&
      `Dropped ${plural(dropped.length, "edit")}: ${droppedSummary(dropped)}.`,
  ]
    .filter(Boolean)
    .join(" ")
  return { docs, ats, claimCheck, note, changed: true }
}

/** Must-haves an experience bullet or project names, which AI screeners read as used rather than listed. */
const mustsInWork = (ats: AtsReport) =>
  ats.matched.filter(
    (m) => m.importance === "must" && m.sections && inWork(m.sections)
  ).length

function placement(place: ReturnType<typeof workPlace>) {
  if (!place) return "leave it where it is"
  return "role" in place
    ? `write it into a bullet under ${place.role} that cites that chunk`
    : `list the project ${place.project}`
}
