import type { z } from "zod"

import { PlainError } from "@/lib/ai/plain"
import type { Tier } from "@/lib/ai/provider"

import type { skillResult } from "./results"

export class NotReady extends PlainError {
  constructor(
    message: string,
    readonly first: { name: string; input: Record<string, unknown> },
  ) {
    super(message)
  }
}

export type SkillContext = {
  unattended: boolean
  taskId?: string
  budgetChecked?: boolean
  signal?: AbortSignal
  skill?: string
  progress?: (detail: string) => void
}

type Skill<I extends z.ZodType = z.ZodType, R extends z.infer<typeof skillResult> = never> = {
  name: R["kind"]
  description: string
  input: I
  run: (input: z.infer<I>, context: SkillContext) => Promise<R>
  cost?: {
    typical: Partial<Record<Tier, { input: number; output: number }>>
    free?: (input: z.infer<I>) => Promise<boolean>
  }
  ready?: (input: z.infer<I>) => Promise<void>
}

export const defineSkill = <I extends z.ZodType, R extends z.infer<typeof skillResult>>(
  skill: Skill<I, R>,
) => skill
