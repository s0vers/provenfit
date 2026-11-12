import { z } from "zod"

import { collections } from "@/lib/knowledge/collections"

// What each skill returns. This file holds only shapes, so the components that render results can import it
// without pulling server code into the browser.

export const importDocumentResult = z.object({
  kind: z.literal("import_document"),
  name: z.string(),
  collection: z.enum(collections),
  facts: z.array(z.string()),
  added: z.number(),
  duplicate: z.boolean(),
})

/** Every skill result, told apart by `kind`. A message carries one of these when a skill ran for it. */
export const skillResult = z.discriminatedUnion("kind", [importDocumentResult])
export type SkillResult = z.infer<typeof skillResult>
