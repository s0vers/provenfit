import type { z } from "zod"

import type { skillResult } from "./results"

/** Who a skill is running for. Unattended runs are held to the daily budget. */
export type SkillContext = {
  unattended: boolean
  taskId?: string
  /** See the same field on a model call: the caller checked the budget before starting this skill. */
  budgetChecked?: boolean
  /** Aborts when the user stops the task the skill runs in. Every model call the skill makes is given it. */
  signal?: AbortSignal
  /** The skill this runs in, set by `runSkill`, so every model call it makes is recorded under it. */
  skill?: string
  /** Says what a skill with many parts is on now, such as the repository being read, for the user to see. */
  progress?: (detail: string) => void
}

/**
 * A named workflow: the prompts and steps for one user-facing job. Its result has one shape with a `kind`, and
 * one component renders that kind wherever it appears.
 */
type Skill<I extends z.ZodType = z.ZodType, R extends z.infer<typeof skillResult> = never> = {
  name: R["kind"]
  description: string
  input: I
  run: (input: z.infer<I>, context: SkillContext) => Promise<R>
}

// Only here to infer a skill's types where it is written.
export const defineSkill = <I extends z.ZodType, R extends z.infer<typeof skillResult>>(
  skill: Skill<I, R>,
) => skill
