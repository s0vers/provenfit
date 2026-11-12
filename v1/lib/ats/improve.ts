import "server-only"

import { z } from "zod"

import {
  IMPROVE_GAP,
  inWork,
  keywordSkillsFirst,
  needsImprove,
  workPlace,
} from "@/lib/ats-keywords"
import { score } from "@/lib/ats/score"
import { atsKeywordsFor } from "@/lib/ats/support"
import { checkClaims } from "@/lib/claims"
import type {
  Application,
  AtsReport,
  ClaimCheck,
  GeneratedDocs,
  KnowledgeBase,
} from "@/lib/domain"
import { knowledgeBlock } from "@/lib/knowledge"
import { generateJson } from "@/lib/llm"
import { resumeRole } from "@/lib/passages"
import {
  applyEdits,
  droppedSummary,
  editedPlaces,
  keywordsLost,
  plural,
  type DroppedEdit,
} from "@/lib/resume-edits"
import { currentTask } from "@/lib/tasks/context"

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
