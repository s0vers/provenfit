// What the agent is doing while a skill runs, by the skill's name. A skill ends in a result card, so it is shown
// on its own in a reply. Everything else the agent calls is a tool, shown as assistant-ui's tool card.
export const skillSteps: Record<string, string> = {
  // Not a skill: the list of what the agent has done and is doing in the turn being worked on.
  working: "Working",
  // Not a skill either: the line under a reply saying what the turn used. Listed so it shows on its own.
  spent: "What this reply used",
  // Nor this: the paid steps a reply stopped at, waiting for the user's Go. Listed so it shows on its own.
  held: "Waiting for your Go",
  // Nor this: a step that could not run yet, offering the step it needs. Listed so it shows on its own.
  "not-ready": "Needs a step first",
  ask_gaps: "Finding open questions",
  ats_check: "Running the ATS check",
  build_cv: "Writing the CV",
  build_resume: "Writing the resume",
  connect_github: "Starting the GitHub sign-in",
  daily_search: "Running your searches",
  find_jobs: "Searching the boards",
  import_document: "Reading what you shared",
  import_github: "Reading your GitHub",
  interview_prep: "Preparing for the interview",
  learn_from_feedback: "Noting your feedback",
  // Not a skill: Ask in chat on a node of the profile map, whose card opens the chat.
  map_node: "Opening",
  pick_jobs: "Ranking the jobs",
  propose_search: "Choosing positions to suggest",
  read_posting: "Reading the posting",
  reevaluate: "Refreshing the reviews",
  review_job: "Reviewing the job",
  track_application: "Updating the application",
  write_cover_letter: "Writing the cover letter",
}

/** What the agent is doing, in words, for every step it reports: a skill, a tool, or its own thinking. */
export const stepLabels: Record<string, string> = {
  ...skillSteps,
  thinking: "Thinking",
  waiting: "Waiting for the provider, which is busy",
  writing: "Writing the reply",
  retrieve: "Looking up what I know about you",
  fetch_page: "Reading the page",
  scrape: "Reading the posting's details",
  search_jobs: "Searching the boards",
  connect_board: "Finding the company's jobs",
  make_pdf: "Making the PDF",
  save_settings: "Saving your settings",
}

/** The same tools once they have finished, for the row that stays in the reply. */
export const toolDone: Record<string, string> = {
  retrieve: "Looked up what I know about you",
  fetch_page: "Read the page",
  scrape: "Read the posting's details",
  search_jobs: "Searched the boards",
  connect_board: "Found the company's jobs",
  make_pdf: "Made the PDF",
  save_settings: "Saved your settings",
}

export const isSkill = (name: string) => name in skillSteps
