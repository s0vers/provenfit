import { connectGithub } from "./connect-github"
import { dailySearch } from "./daily-search"
import { PlainError } from "@/lib/ai/plain"
import { estimateRun } from "@/lib/ai/budget"

import type { SkillContext } from "./define"
import { findJobs } from "./find-jobs"
import { importDocument } from "./import-document"
import { importGithub } from "./import-github"
import { interviewPrep } from "./interview-prep"
import { learnFromFeedback } from "./learn-from-feedback"
import { pickJobs } from "./pick-jobs"
import { proposeSearch } from "./propose-search"
import { askGaps, reevaluate } from "./reevaluate"
import { readPosting } from "./read-posting"
import { reviewJob } from "./review-job"
import { atsCheck } from "./ats-check"
import { buildCv, buildResume, writeCoverLetter } from "./write"
import { trackApplication } from "./track-application"
import { skillResult, type SkillResult } from "./results"

/** Every skill, by the name the model calls it. A skill that is not listed here cannot be run. */
export const skills = {
  ask_gaps: askGaps,
  ats_check: atsCheck,
  build_cv: buildCv,
  build_resume: buildResume,
  connect_github: connectGithub,
  daily_search: dailySearch,
  find_jobs: findJobs,
  import_document: importDocument,
  import_github: importGithub,
  interview_prep: interviewPrep,
  learn_from_feedback: learnFromFeedback,
  pick_jobs: pickJobs,
  propose_search: proposeSearch,
  reevaluate,
  read_posting: readPosting,
  review_job: reviewJob,
  track_application: trackApplication,
  write_cover_letter: writeCoverLetter,
} as const

type SkillName = keyof typeof skills

export class UnknownSkill extends PlainError {}

/** Runs a skill by name, checking what goes in and what comes out. This is the only way a skill is run. */
export async function runSkill(
  name: string,
  input: unknown,
  context: SkillContext,
): Promise<SkillResult> {
  const skill = (skills as Record<string, (typeof skills)[SkillName]>)[name]
  if (!skill) throw new UnknownSkill(`There is no skill called "${name}".`)
  const run = skill.run as (input: unknown, context: SkillContext) => Promise<unknown>
  return skillResult.parse(await run(skill.input.parse(input), { ...context, skill: name }))
}

/**
 * Throws `NotReady` when a skill cannot run with this input yet, as its `ready` says. A skill without one, or an
 * input it does not take, passes: running it says what is wrong.
 */
export async function checkReady(name: string, input: unknown) {
  const skill = (skills as Record<string, (typeof skills)[SkillName]>)[name]
  const ready = skill && "ready" in skill ? skill.ready : undefined
  const given = skill?.input.safeParse(input)
  if (ready && given?.success) await (ready as (input: unknown) => Promise<void>)(given.data)
}

/**
 * What running a skill with this input would cost, for a skill that waits for the user's Go: `{ usd }`, with
 * null when the model has no known price. Null when it would not wait: the skill has no cost, the input would be
 * answered from storage, or the input is not one the skill takes, which running it will say.
 */
export async function estimate(
  name: string,
  input: unknown,
): Promise<{ usd: number | null } | null> {
  const skill = (skills as Record<string, (typeof skills)[SkillName]>)[name]
  const cost = skill && "cost" in skill ? skill.cost : undefined
  if (!cost) return null
  const given = skill.input.safeParse(input)
  if (!given.success) return null
  const free = cost.free as ((input: unknown) => Promise<boolean>) | undefined
  if (free && (await free(given.data))) return null
  return { usd: await estimateRun(name, cost.typical) }
}
