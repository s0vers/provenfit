import { z } from "zod"

export const AtsKeywordsSchema = z.object({
  keywords: z
    .array(
      z.object({
        term: z.string(),
        aliases: z
          .array(z.string())
          .describe(
            "Other spellings or abbreviations of the same term, e.g. JS for JavaScript, Postgres for PostgreSQL; never a broader word, such as Workflows for Long-running workflows"
          ),
        kind: z.enum([
          "skill",
          "tool",
          "certification",
          "title",
          "domain",
          "soft",
        ]),
        importance: z.enum(["must", "nice"]),
        quote: z
          .string()
          .describe(
            "The posting's own words this keyword comes from, copied exactly, under 15 words"
          ),
      })
    )
    .describe(
      "10 to 25 terms a keyword-matching ATS would screen for, in the posting's own spelling"
    ),
})
export type AtsKeyword = z.infer<typeof AtsKeywordsSchema>["keywords"][number]

export type ResumeSection =
  "header" | "summary" | "skills" | "experience" | "projects" | "education"

/** How the printed resume PDF reads to a keyword-matching ATS. Computed from the PDF's own text, not the draft. */
export type AtsReport = {
  /** 0 to 100. */
  score: number
  /** The score with every keyword the profile supports on the page. Reports from before it was added lack it. */
  ceiling?: number
  /**
   * `quote` is the posting's words the keyword came from, so you can see why it counts. `sections` is where the
   * PDF names it. `work` is set on a must-have no experience bullet or project names yet: the fact that shows it
   * in work, which an edit can write into the resume. Reports from before sections were added lack both.
   */
  matched: {
    term: string
    importance: "must" | "nice"
    quote?: string
    sections?: ResumeSection[]
    work?: string
  }[]
  /**
   * `inProfile` means the knowledge base has it, so a revision could add it truthfully. `support` is the fact that
   * shows it when the profile names the work in other words, such as Redux Toolkit for state management. `points`
   * is what it costs.
   */
  missing: {
    term: string
    importance: "must" | "nice"
    inProfile: boolean
    support?: string
    points?: number
    quote?: string
  }[]
  checks: { id: string; label: string; ok: boolean; detail: string }[]
  scoredAt: string
}
