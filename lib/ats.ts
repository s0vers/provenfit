import "server-only"

import { createHash } from "node:crypto"

import { extractText } from "unpdf"
import { z } from "zod"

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
import {
  DENIAL,
  eitherOr,
  has,
  haystack,
  inWork,
  isScreenable,
  mentions,
  normalize,
  quotedFrom,
  resumeSections,
  sectionsWith,
  tightened,
  workPlace,
} from "@/lib/ats-keywords"
import { query } from "@/lib/db"
import { chunkTag } from "@/lib/knowledge"
import { generateJson } from "@/lib/llm"
import { editResume, fixClaims, resumeCandidate } from "@/lib/match"
import { requirementsFor, type JobRequirements } from "@/lib/requirements"
import { claimPassages } from "@/lib/passages"
import { renderResume } from "@/lib/pdf/documents"
import { onePageLadder } from "@/lib/pdf/fit"
import { store } from "@/lib/store"
import { currentTask } from "@/lib/tasks/context"

const SYSTEM = `You list the keywords a keyword-matching ATS would screen a job posting for, in terms of the candidate.
Take only terms the posting states, in its own spelling. Skip benefits, perks, and company boilerplate.
Never take the company's own industry, product, customers, or features as a keyword: "a platform for property management companies" asks nothing of the candidate. A domain counts only when the posting asks for experience in it.
Each keyword is a short literal term of one to three words, as it would appear on a resume: a skill, tool, platform, certification, domain, or title. Never a descriptive phrase such as "production code experience" or "autonomous work"; a resume would not contain it word for word.
Work style, personality, years of experience, seniority, and employment type are not keywords ("generalist", "autonomous", "ownership", "mid-level", "full-time"), even when a must requirement states them; the fit review judges those.
Importance follows REQUIREMENTS, the posting's stated requirements: "must" only for a term a must requirement names. A tool from the company's stack, a description of the work, or one of several areas the role may cover is "nice", unless a must requirement names it.
For each keyword, quote the posting's own words it comes from, copied exactly in the posting's language. Never translate the quote, even when the keyword itself is English.`

/**
 * Keywords per posting, extracted once and cached on the posting row. A job with no row is scored uncached.
 * A keyword the posting never names is dropped: the model cannot score a resume against a term the employer
 * never wrote.
 */
export async function atsKeywordsFor(
  job: JobPosting,
  traceId?: string
): Promise<AtsKeyword[]> {
  const cached = await store.atsKeywords(job.id)
  if (cached) return eitherOr(cached.filter(isScreenable))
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
  const posting = `${job.title}\n${job.description}`
  const keywords = value.keywords
    .filter(isScreenable)
    .map(tightened)
    .flatMap((k) => quotedFrom(posting, k) ?? [])
  // An empty list is cached too, so a posting with nothing to screen for is not re-read on every page open.
  await store.saveAtsKeywords(job.id, keywords)
  return eitherOr(keywords)
}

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

/** Scores the resume PDF as it downloads: posting keywords found in its text, plus the parse checks. */
export const scoreResume = (kb: KnowledgeBase, application: Application) =>
  score(kb, application).then((s) => s.report)

/** The report, and how many bullets of each role fit on the page, which only an edit needs. */
async function score(
  kb: KnowledgeBase,
  application: Application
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
  // Only career facts can back a keyword, as in the claim check: search rules and past applications are not
  // skills. A sentence that names a skill to deny it ("has never used Python") is a gap, not support.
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
  const support = await supportFor(
    kb,
    [
      ...absent.filter((k) => !mentions(profileText, k)),
      ...listed.filter((k) => !namedInWork.has(k)),
    ],
    application.runId
  )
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
 * Works every keyword the profile supports into the resume at once, and writes must-haves that are only listed
 * into bullets under the role where the work happened. Each round tells the editor what must stay as well as
 * what to add, because an edit that only adds pushes other keywords off a one-page resume. Rounds stop when
 * nothing is left to do or a round gains neither score nor must-haves in work, and the best round is kept; a
 * round that adds unsupported claims never wins.
 */
export async function improveForAts(
  kb: KnowledgeBase,
  application: Application
) {
  const keywords = await atsKeywordsFor(application.job, application.runId)
  // Scored fresh: a stored report may come from older keywords or an older profile, so it is not a fair baseline.
  const first = await score(kb, application)
  const start = first.report
  let best: {
    docs: GeneratedDocs
    ats: AtsReport
    printedBullets: number
    claimCheck?: ClaimCheck
    note: string
  } = {
    docs: application.docs,
    ats: start,
    printedBullets: first.printedBullets,
    claimCheck: application.claimCheck,
    note: "",
  }
  let rejected = ""
  const task = currentTask()
  for (let round = 0; round < IMPROVE_ROUNDS; round++) {
    const stage = `round-${round + 1}`
    const workable = best.ats.missing.filter((m) => m.inProfile)
    const toShow = best.ats.matched.filter((m) => m.work)
    // Moving one must-have into a bullet must not reword another out of one.
    const inBullets = best.ats.matched
      .filter(
        (m) => m.importance === "must" && m.sections && inWork(m.sections)
      )
      .map((m) => m.term)
    if (!workable.length && !toShow.length) break
    void task?.stage(
      stage,
      "running",
      `Round ${round + 1} of ${IMPROVE_ROUNDS}: ${[...workable, ...toShow].map((m) => m.term).join(", ")}`
    )
    const constraints = [
      `KEEP ON THE PAGE, every one of these already matches the posting: ${best.ats.matched.map((m) => m.term).join(", ")}`,
      inBullets.length &&
        `KEEP IN THE BULLETS OR PROJECTS that name them now, word for word: ${inBullets.join(", ")}`,
      // A keyword the profile names in other words is written next to the tool that shows it, so the page says it word for word.
      workable.length &&
        `ADD where the profile supports them: ${workable.map((m) => (m.support ? `${m.term} (shown by chunk ${m.support}; name it alongside what that chunk says)` : m.term)).join(", ")}`,
      toShow.length &&
        `SHOW IN WORK, must-haves only the headline, summary, or skills name now: ${toShow.map((m) => `${m.term} (shown by chunk ${m.work}; ${placement(workPlace(kb, m.work!))})`).join(", ")}. Use the keyword's own words, not a paraphrase, as ordinary lowercase words in a plain sentence: "Set up unit testing with Jest for the billing service", never "Built Unit Testing". Describe the work as that chunk does and follow the guidance chunks: never name a client, product, or project they say to keep confidential. Keep each in the skills too.${Number.isFinite(best.printedBullets) ? ` Only the first ${best.printedBullets} bullets of each role print, so put each one in a printed bullet: reword the most fitting of those to name it, or move the bullet that names it up.` : ""}`,
      "Only about the first ten skills print, so list posting keywords first and drop skills the posting never mentions before dropping a keyword. A keyword may also go in the summary or headline, which always print.",
    ]
      .filter(Boolean)
      .join("\n")
    const edited = await editResume(
      kb,
      { ...application, docs: best.docs },
      [
        workable.length &&
          `Work in these posting keywords: ${workable.map((m) => m.term).join(", ")}.`,
        toShow.length &&
          `Show these must-haves in experience bullets: ${toShow.map((m) => m.term).join(", ")}.`,
      ]
        .filter(Boolean)
        .join(" "),
      constraints
    )
    // Only resume passages this round wrote count. The check also reads the letter, which Improve never touches,
    // and as a model it flags a few different phrases from run to run, so a sentence the round left alone was
    // already accepted and is not this round's fault.
    const before = new Set(claimPassages(best.docs, kb).map((p) => p.text))
    const rewritten = (docs: GeneratedDocs) => {
      const written = new Set(
        claimPassages(docs, kb)
          .filter((p) => !p.location.startsWith("P") && !before.has(p.text))
          .map((p) => p.location)
      )
      return (location: string) => written.has(location)
    }
    const flagged = (check: ClaimCheck, docs: GeneratedDocs) =>
      check.unsupported.filter((u) => rewritten(docs)(u.location)).length
    // A round whose claim check failed is unchecked, not clean, so it can never win.
    if (!edited.claimCheck) {
      rejected = "the claim check could not run"
      void task?.stage(stage, "failed", `Round ${round + 1}: ${rejected}`)
      continue
    }
    // An edit that works a keyword in by overstating it, such as "owns frontend architecture", gets those
    // phrases corrected instead of losing the whole round.
    const fixed = flagged(edited.claimCheck, edited.docs)
      ? await fixClaims(kb, edited.docs, edited.claimCheck, {
          job: application.job,
          candidate: resumeCandidate(kb),
          known: new Set(kb.chunks.map((c) => c.id)),
          runId: application.runId,
          scope: rewritten(edited.docs),
        })
      : { docs: edited.docs, claimCheck: edited.claimCheck }
    const docs = keywordSkillsFirst(fixed.docs, keywords)
    const { report: ats, printedBullets } = await score(kb, {
      ...application,
      docs,
    })
    // A round must gain keywords or must-haves shown in work, lose neither, and write no unsupported claim. An
    // edit varies from run to run, so a rejected round is tried again from the best resume so far.
    const reworded = best.ats.matched
      .filter((m) => inBullets.includes(m.term))
      .filter(
        (m) =>
          !ats.matched.some(
            (n) => n.term === m.term && n.sections && inWork(n.sections)
          )
      )
      .map((m) => m.term)
    const unsupportedLeft = flagged(fixed.claimCheck, fixed.docs)
    rejected =
      ats.score < best.ats.score
        ? `the edit lost keywords (score ${ats.score})`
        : reworded.length
          ? `the edit took ${reworded.join(", ")} out of your bullets`
          : unsupportedLeft
            ? `the edit wrote ${unsupportedLeft} ${unsupportedLeft === 1 ? "claim" : "claims"} your profile does not support`
            : ats.score === best.ats.score &&
                mustsInWork(ats) <= mustsInWork(best.ats)
              ? "the edit put no keyword where it counts"
              : ""
    void task?.stage(
      stage,
      rejected ? "failed" : "done",
      `Round ${round + 1}: ${rejected || `ATS score ${ats.score}`}`
    )
    if (rejected) continue
    best = {
      docs,
      ats,
      printedBullets,
      claimCheck: fixed.claimCheck,
      note: edited.note,
    }
  }
  const changes = [
    best.ats.score > start.score &&
      `ATS score ${start.score} to ${best.ats.score}.`,
    mustsInWork(best.ats) > mustsInWork(start) &&
      `Must-haves in your experience ${mustsInWork(start)} to ${mustsInWork(best.ats)}.`,
  ].filter(Boolean)
  const note = changes.length
    ? `${changes.join(" ")} ${best.note}`.trim()
    : `No change: ${rejected || "nothing on this resume can move"}.`
  const { printedBullets: _, ...result } = best
  return { ...result, note, changed: changes.length > 0 }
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
