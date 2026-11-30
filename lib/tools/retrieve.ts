import { z } from "zod"

import { collections } from "@/lib/knowledge/collections"
import { retrieve as retrieveFacts } from "@/lib/knowledge/retrieve"
import { recall } from "@/lib/knowledge/route"

import { defineTool } from "./define"

export const retrieve = defineTool({
  name: "retrieve",
  description:
    "Find the facts about the user closest to a question, each with its document, in some collections if given. Give node, a name on their profile map, to open that node's facts.",
  input: z.object({
    question: z.string().min(1),
    collections: z.array(z.enum(collections)).min(1).optional(),
    limit: z.number().int().min(1).max(40).optional(),
    node: z.string().min(1).optional(),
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
    node: z.string().optional(),
  }),
  run: async ({ question, node, ...options }) =>
    (node && (await recall(node, question, options))) || {
      facts: await retrieveFacts(question, options),
    },
})
