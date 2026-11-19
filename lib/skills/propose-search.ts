import { z } from "zod"

import { defineSkill } from "./define"
import type { proposeSearchResult } from "./results"

export const proposeSearch = defineSkill({
  name: "propose_search",
  description:
    "Suggest positions to search for when the user wants jobs but named no titles: a short name for the search, four to six titles their facts support, and a country only if they named one. They edit and confirm the list; do not call find_jobs until they have.",
  input: z.object({
    search: z.string().min(1).max(60),
    titles: z.array(z.string().min(1).max(80)).min(2).max(8),
    country: z.string().max(60).optional(),
  }),
  run: async ({ search, titles, country }): Promise<z.infer<typeof proposeSearchResult>> => ({
    kind: "propose_search",
    search,
    titles: [...new Set(titles.map((title) => title.trim()))],
    country: country?.trim() ?? "",
  }),
})
