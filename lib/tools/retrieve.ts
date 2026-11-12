import { z } from "zod"

import { collections } from "@/lib/knowledge/collections"
import { retrieve as retrieveFacts } from "@/lib/knowledge/retrieve"

import { defineTool } from "./define"

export const retrieve = defineTool({
  name: "retrieve",
  description:
    "Find the facts about the user that are closest to a question, each with the document it came from. Limit it to some collections when the question is about one kind of source.",
  input: z.object({
    question: z.string().min(1),
    collections: z.array(z.enum(collections)).min(1).optional(),
    limit: z.number().int().min(1).max(40).optional(),
  }),
  output: z.object({
    facts: z.array(
      z.object({
        id: z.string(),
        text: z.string(),
        collection: z.enum(collections),
        source: z.object({ name: z.string(), origin: z.string() }),
        score: z.number(),
      }),
    ),
  }),
  run: async ({ question, ...options }) => ({ facts: await retrieveFacts(question, options) }),
})
