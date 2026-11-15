import type { z } from "zod"

import { PlainError } from "@/lib/ai/plain"
import type { Tier } from "@/lib/ai/provider"

import type { skillResult } from "./results"

/**
 * A step that cannot run yet, such as an ATS check before a resume is written: why, in plain words, and the step
 * that makes it ready. Where a step waits for the user's Go, that step waits with it, first, on the same card.
 */
export class NotReady extends PlainError {
  constructor(
    message: string,
    readonly first: { name: string; input: Record<string, unknown> },
  ) {
    super(message)
  }
}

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
  /**
   * For a skill that only runs on the user's say, such as writing a resume: what one run usually uses on each
   * tier, for estimating its cost before it has run here, and whether an input would be answered from storage and
   * spend nothing. A skill with a cost waits for the user's Go in a reply.
   */
  cost?: {
    typical: Partial<Record<Tier, { input: number; output: number }>>
    free?: (input: z.infer<I>) => Promise<boolean>
  }
  /**
   * Throws `NotReady` when this input cannot run yet. Asked before the skill runs and before it waits for a Go,
   * so the user is never asked to approve a cost for a step that would only fail.
   */
  ready?: (input: z.infer<I>) => Promise<void>
}

// Only here to infer a skill's types where it is written.
export const defineSkill = <I extends z.ZodType, R extends z.infer<typeof skillResult>>(
  skill: Skill<I, R>,
) => skill
