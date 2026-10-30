/** How a keyword-matching ATS reads an application's resume, and the one pass that edits it to read better. */
export { improveForAts } from "@/lib/ats/improve"
export { scoreResume } from "@/lib/ats/score"
export {
  atsKeywordsFor,
  keywordPlan,
  supportFor,
  type KeywordPlan,
} from "@/lib/ats/support"
