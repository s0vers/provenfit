import type { SkillContext } from "./define"
import { findJobs } from "./find-jobs"
import { importDocument } from "./import-document"
import { importGithub } from "./import-github"
import { pickJobs } from "./pick-jobs"
import { readPosting } from "./read-posting"
import { reviewJob } from "./review-job"
import { atsCheck } from "./ats-check"
import { buildCv, buildResume, writeCoverLetter } from "./write"
import { skillResult, type SkillResult } from "./results"

/** Every skill, by the name the model calls it. A skill that is not listed here cannot be run. */
export const skills = {
  ats_check: atsCheck,
  build_cv: buildCv,
  build_resume: buildResume,
  find_jobs: findJobs,
  import_document: importDocument,
  import_github: importGithub,
  pick_jobs: pickJobs,
  read_posting: readPosting,
  review_job: reviewJob,
  write_cover_letter: writeCoverLetter,
} as const

export type SkillName = keyof typeof skills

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
  return skillResult.parse(await run(skill.input.parse(input), context))
}
