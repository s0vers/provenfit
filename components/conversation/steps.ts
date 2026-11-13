// What the agent is doing while a skill runs, by the skill's name. A skill ends in a result card, so it is shown
// on its own in a reply. Everything else the agent calls is a tool, shown as assistant-ui's tool card.
export const skillSteps: Record<string, string> = {
  // Not a skill: the wait before the model has written or called anything, shown the same way so the user
  // always sees that something is happening.
  thinking: "Thinking",
  ask_gaps: "Finding open questions",
  ats_check: "Running the ATS check",
  build_cv: "Writing the CV",
  build_resume: "Writing the resume",
  daily_search: "Running your searches",
  find_jobs: "Searching the boards",
  import_document: "Reading what you shared",
  import_github: "Reading your GitHub",
  interview_prep: "Preparing for the interview",
  learn_from_feedback: "Noting your feedback",
  pick_jobs: "Ranking the jobs",
  read_posting: "Reading the posting",
  reevaluate: "Refreshing the reviews",
  review_job: "Reviewing the job",
  track_application: "Updating the application",
  write_cover_letter: "Writing the cover letter",
}

export const isSkill = (name: string) => name in skillSteps
