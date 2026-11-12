import type { z } from "zod"

/**
 * One capability the model, a skill, the worker or a test can call. The description is what the model reads to
 * decide when to use it. Input and output are checked on every call, so a tool can trust what it is given and
 * its caller can trust what comes back.
 */
export type Tool<I extends z.ZodType = z.ZodType, O extends z.ZodType = z.ZodType> = {
  name: string
  description: string
  input: I
  output: O
  run: (input: z.infer<I>) => Promise<z.infer<O>>
}

// Only here to infer a tool's types from its schemas where it is written.
export const defineTool = <I extends z.ZodType, O extends z.ZodType>(tool: Tool<I, O>) => tool
