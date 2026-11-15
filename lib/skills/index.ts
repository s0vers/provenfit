import { connectGithub } from "./connect-github"
import { dailySearch } from "./daily-search"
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

export class UnknownSkill extends Error {}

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
