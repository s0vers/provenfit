import "server-only"

import { extractText } from "unpdf"

import {
  haystack,
  inWork,
  mentions,
  resumeSections,
  sectionsWith,
  workPlace,
} from "@/lib/ats-keywords"
import { CHECKS } from "@/lib/ats/checks"
import { atsKeywordsFor, careerFacts, supportFor } from "@/lib/ats/support"
import type {
  Application,
  AtsKeyword,
  AtsReport,
  KnowledgeBase,
} from "@/lib/domain"
import { renderResume } from "@/lib/pdf/documents"
import { onePageLadder } from "@/lib/pdf/fit"
import { currentTask } from "@/lib/tasks/context"

const KEYWORD_POINTS = 85
const CHECK_POINTS = 15
const WEIGHT = { must: 2, nice: 1 } as const

/**
 * Scores the resume PDF as it downloads: posting keywords found in its text, plus the parse checks. With the
 * support a keyword plan already found for this posting, scoring makes no model call.
 */
export const scoreResume = (
  kb: KnowledgeBase,
  application: Application,
  support?: Map<string, string>
) => score(kb, application, support).then((s) => s.report)

/** The report, and how many bullets of each role fit on the page, which only an edit needs. */
export async function score(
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
