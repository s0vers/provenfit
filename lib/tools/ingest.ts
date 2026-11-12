import { z } from "zod"

import { collections } from "@/lib/knowledge/collections"
import { ingest as ingestDocument } from "@/lib/knowledge/ingest"

import { defineTool } from "./define"

export const ingest = defineTool({
  name: "ingest",
  description:
    "Store a document and the facts taken from it in one collection. A document that is already stored there is left as it is.",
  input: z.object({
    collection: z.enum(collections),
    origin: z.string().min(1),
    name: z.string().min(1),
    content: z.string().min(1),
    facts: z.array(z.string().min(1)).min(1),
  }),
  output: z.object({ added: z.number(), duplicate: z.boolean() }),
  run: async (document) => {
    const { added, duplicate } = await ingestDocument(document)
    return { added, duplicate }
  },
})
