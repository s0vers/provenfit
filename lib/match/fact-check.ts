import "server-only"

import { z } from "zod"

import { checkClaims } from "@/lib/claims"
import type {
  ClaimCheck,
  GeneratedDocs,
  JobPosting,
  KnowledgeBase,
  Warnings,
} from "@/lib/domain"
import { generateJson } from "@/lib/llm"
import { groundDocs } from "@/lib/match/ground"
import { STATUS_RULES, VOICE } from "@/lib/match/prompts"
import { claimPassages } from "@/lib/passages"
import { currentTask, fallible } from "@/lib/tasks/context"

const checked = ({ unsupported: { length } }: ClaimCheck) =>
  length
    ? `${length} unsupported ${length === 1 ? "claim" : "claims"}`
    : "Every claim is supported"

/** The claim check as its own stage. A check that fails leaves the documents unchecked rather than failing them. */
export async function checkedClaims(
  kb: KnowledgeBase,
  docs: GeneratedDocs,
  runId?: string,
  warnings?: Warnings
) {
  const task = currentTask()
  void task?.stage("check", "running", "Checking every claim")
  const check = await fallible(
    "check",
    "claims-unchecked",
    () => checkClaims(kb, docs, runId),
    warnings
  )
  void task?.stage(
    "check",
    check ? "done" : "failed",
    check ? checked(check) : "The claim check could not run"
  )
  return check
}

/**
 * Rewrites only the passages the fact-check flagged, so a fix cannot disturb the rest of the documents, then
 * checks again. A revision can fix one claim and add others, so it only wins with fewer unsupported claims.
 */
export async function fixClaims(
  kb: KnowledgeBase,
  docs: GeneratedDocs,
  check: ClaimCheck,
  {
    job,
    candidate,
    evidence,
    known,
    runId,
  }: {
    job: JobPosting
    /** What the reviser may ground a correction in that is the same for every posting, so it stays cached. */
    candidate: string
    /** What else it may ground a correction in, chosen for this posting. */
    evidence: string
    /** Chunk ids a citation may name. */
    known: Set<string>
    runId?: string
  }
): Promise<{ docs: GeneratedDocs; claimCheck: ClaimCheck }> {
  const unchanged = { docs, claimCheck: check }
  const corrections = check.unsupported
  if (!corrections.length) return unchanged
  const flagged = new Set(corrections.map((c) => c.location))
  const passages = claimPassages(docs, kb).filter((p) =>
    flagged.has(p.location)
  )
  const task = currentTask()
  void task?.stage(
    "fix",
    "running",
    `Correcting ${corrections.length} unsupported ${corrections.length === 1 ? "claim" : "claims"}`
  )
  const revised = await generateJson(FixesSchema, {
    purpose: "revise",
    runId,
    context: candidate,
    system: REVISER_SYSTEM,
    parts: [
      {
        type: "text",
        text: `${evidence}\n\nPASSAGES\n${passages.map((p) => `[${p.location}] ${p.text}`).join("\n\n")}\n\nCORRECTIONS\n${corrections.map((c) => `- [${c.location}] "${c.claim}": ${c.reason}`).join("\n")}`,
      },
    ],
  }).then(
    ({ value }) =>
      groundDocs(
        kb,
        applyFixes(
          docs,
          value.fixes.filter((f) => flagged.has(f.location))
        ),
        job,
        known
      ),
    () => undefined
  )
  if (!revised) {
    void task?.stage("fix", "failed", "The correction could not run")
    return unchanged
  }
  const recheck = await fallible("fix", "claims-unchecked", () =>
    checkClaims(kb, revised, runId)
  )
  if (!recheck || recheck.unsupported.length >= corrections.length) {
    void task?.stage(
      "fix",
      "failed",
      recheck ? "The correction did not help" : "The recheck could not run"
    )
    return unchanged
  }
  void task?.stage("fix", "done", checked(recheck))
  return {
    docs: revised,
    claimCheck: { ...recheck, revisedFrom: check.unsupported.length },
  }
}

const FixesSchema = z.object({
  fixes: z.array(
    z.object({
      location: z
        .string()
        .describe("The passage label, such as P2, S, or B0.1"),
      text: z
        .string()
        .describe(
          "The whole passage with every unsupported claim removed or corrected; empty to drop the passage"
        ),
    })
  ),
})

const REVISER_SYSTEM = `You correct a candidate's application documents after a fact-check. For each listed passage, remove every claim named in CORRECTIONS or reword it to what the evidence chunks actually show, and keep the rest of the passage as written.
Never add a claim that is not already in the passage, except a number a correction says was left out: put it back as its source states it. Never write chunk ids or brackets in the text.
${VOICE}
${STATUS_RULES}`

/**
 * Replaces passages by their claim-check labels: P1 is the first letter paragraph, S the summary, H the headline,
 * B0.1 a bullet.
 */
function applyFixes(
  docs: GeneratedDocs,
  fixes: z.infer<typeof FixesSchema>["fixes"]
): GeneratedDocs {
  const text = new Map(fixes.map((f) => [f.location, f.text.trim()]))
  const keep = (location: string) => text.get(location) !== ""
  return {
    ...docs,
    coverLetter: {
      ...docs.coverLetter,
      paragraphs: docs.coverLetter.paragraphs
        .map((p, i) => ({
          ...p,
          text: text.get(`P${i + 1}`) ?? p.text,
          location: `P${i + 1}`,
        }))
        .filter((p) => keep(p.location))
        .map(({ location: _, ...p }) => p),
    },
    resume: {
      ...docs.resume,
      headline: text.get("H") || docs.resume.headline,
      summary: text.get("S") || docs.resume.summary,
      experience: docs.resume.experience.map((role) => ({
        ...role,
        bullets: role.bullets
          .map((b, i) => ({
            ...b,
            text: text.get(`B${role.experienceIndex}.${i}`) ?? b.text,
            location: `B${role.experienceIndex}.${i}`,
          }))
          .filter((b) => keep(b.location))
          .map(({ location: _, ...b }) => b),
      })),
    },
  }
}
