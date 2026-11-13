import { z } from "zod"

import { defineSkill } from "./define"
import type { proposeSearchResult } from "./results"

/**
 * Shows the user the positions the agent would search for, as a list they can edit and confirm. It asks no
 * model and stores nothing: the titles come from the agent, which read the user's facts, and the search is
 * made only when the user confirms the list.
 */
export const proposeSearch = defineSkill({
  name: "propose_search",
  description:
    "Suggest the positions to search for, when the user wants jobs but has not said which titles. Give a short name for the search, four to six job titles their facts support, as employers write them, and a country only if they named one. The user sees the list, edits it and confirms; do not call find_jobs until they have.",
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
