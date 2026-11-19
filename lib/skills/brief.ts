import { documentLines } from "@/lib/applications/document"

import type { SkillResult } from "./results"

const count = (statuses: string[], wanted: string) =>
  statuses.filter((status) => status === wanted).length

/**
 * What the model in a conversation is told a skill returned. The user sees the whole result as a card, so the
 * model needs only enough to say one sentence and to make its next call: ids, names and counts. Sending it the
 * full result would put a whole resume or review back into every later round of the conversation, and pay for
 * it each time.
 */
export function brief(result: SkillResult): unknown {
  switch (result.kind) {
    case "import_document":
      return {
        saved: result.added,
        alreadySaved: result.duplicate,
        collection: result.collection,
        leftOut: result.leftOut.length,
      }
    case "import_github":
      return {
        repositories: result.repos.length,
        couldNotBeRead: result.failed.length,
        saved: result.repos.reduce((sum, repo) => sum + repo.added, 0),
      }
    case "connect_github":
      // The code is on the card. The model is told only what happens next, so it does not read the code out.
      return {
        shown: "a code for the user to enter on GitHub",
        next: "their repositories are read as soon as they have entered it; say only that",
      }
    case "find_jobs":
      return {
        search: result.search,
        found: result.found,
        new: result.fresh,
        failed: result.failed,
      }
    case "propose_search":
      return {
        search: result.search,
        suggested: result.titles,
        shown: "as a list the user edits and confirms; wait for them",
      }
    case "pick_jobs":
      return {
        search: result.search,
        matches: result.matches.map(({ jobId, title, company, location, note, proof }) => ({
          jobId,
          title,
          company,
          location,
          note,
          reviewed: proof !== null,
        })),
      }
    case "read_posting": {
      const { jobId, title, company, closed, found } = result
      return { jobId, title, company, closed, alreadyStored: found !== undefined }
    }
    case "review_job": {
      const statuses = result.requirements.map((one) => one.status)
      return {
        jobId: result.jobId,
        title: result.title,
        company: result.company,
        summary: result.summary,
        proven: count(statuses, "proven"),
        open: result.requirements.filter((one) => one.status === "open").map((one) => one.text),
        missing: result.requirements
          .filter((one) => one.status === "missing")
          .map((one) => one.text),
      }
    }
    case "build_resume":
    case "build_cv":
    case "write_cover_letter":
      return {
        jobId: result.jobId,
        title: result.title,
        company: result.company,
        lines: documentLines(result.document).length,
        removedAsUnproven: result.removed.length,
      }
    case "ats_check":
      return {
        document: result.document,
        found: result.found,
        total: result.total,
        absent: result.keywords.filter((one) => !one.found).map((one) => one.term),
      }
    case "interview_prep":
      return {
        jobId: result.jobId,
        questions: result.questions.length,
        withNothingProven: result.questions.filter((one) => !one.points.length).length,
      }
    case "learn_from_feedback":
      return { recorded: true, proposed: result.proposed?.statement ?? null }
    case "ask_gaps":
      return { questions: result.questions.map((one) => one.requirement) }
    case "reevaluate":
      return { outOfDate: result.stale, reviewedAgain: result.reviewed.length }
    case "daily_search":
      return {
        searches: result.searches.map(({ name, found, fresh, reviewed }) => ({
          name,
          found,
          new: fresh,
          reviewed: reviewed.length,
        })),
        stopped: result.stopped,
      }
    case "track_application":
      return { title: result.title, company: result.company, stage: result.stage }
    // Everything the card shows, so a question about the node needs no round to look it up.
    case "map_node":
      return {
        node: result.name,
        spellings: result.spellings,
        facts: result.facts.map((fact) => fact.text),
        connections: result.connections.map((one) => one.name),
        proves: result.proof,
      }
  }
}
