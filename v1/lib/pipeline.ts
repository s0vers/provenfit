/** The long operations that find postings and turn them into applications, each started as a task. */
export { embedPostings } from "@/lib/pipeline/embed"
export { errorMessage, errorResponse } from "@/lib/pipeline/errors"
export { startPaste } from "@/lib/pipeline/paste"
export { isNotAJob, prepareJobs } from "@/lib/pipeline/prepare"
export { runSearch, seenJobs, startSearch } from "@/lib/pipeline/search"
export { createApplication, startWrite } from "@/lib/pipeline/write"
