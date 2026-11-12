import type { SkillContext } from "./define"
import { importDocument } from "./import-document"
import { skillResult, type SkillResult } from "./results"

/** Every skill, by the name the model calls it. A skill that is not listed here cannot be run. */
export const skills = { import_document: importDocument } as const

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
  return skillResult.parse(await skill.run(skill.input.parse(input), context))
}
