const notSkillsButShownOnTheirOwn = {
  working: "Working",
  spent: "What this reply used",
  held: "Waiting for your Go",
  map_node: "Opening",
  connect_model: "Asking to connect",
}

export const skillSteps: Record<string, string> = {
  ...notSkillsButShownOnTheirOwn,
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
  pick_jobs: "Ranking the jobs",
  propose_search: "Choosing positions to suggest",
  read_posting: "Reading the posting",
  reevaluate: "Refreshing the reviews",
  review_job: "Reviewing the job",
  track_application: "Updating the application",
  write_cover_letter: "Writing the cover letter",
}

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
