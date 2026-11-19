import type { z } from "zod"

export type Tool<I extends z.ZodType = z.ZodType, O extends z.ZodType = z.ZodType> = {
  name: string
  description: string
  input: I
  output: O
  run: (input: z.infer<I>) => Promise<z.infer<O>>
}

export const defineTool = <I extends z.ZodType, O extends z.ZodType>(tool: Tool<I, O>) => tool
