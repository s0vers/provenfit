import type { Migration } from "../migrate"
import { initial } from "./0001-initial"
import { modelCalls } from "./0002-model-calls"
import { boards } from "./0003-boards"
import { oneGeneralThread } from "./0004-one-general-thread"
import { learning } from "./0005-learning"
import { interviewPrep } from "./0006-interview-prep"
import { taskThread } from "./0007-task-thread"
import { messageParts } from "./0008-message-parts"
import { siteBoards } from "./0009-site-boards"
import { oneRunningTask } from "./0010-one-running-task"
import { severalChats } from "./0011-several-chats"
import { jobRankReview } from "./0012-job-rank-review"
import { jobApplications } from "./0013-job-applications"
import { jobFeedback } from "./0014-job-feedback"
import { oldSearch } from "./0015-old-search"
import { taskResult } from "./0016-task-result"
import { jobThreads } from "./0017-job-threads"
import { profileMap } from "./0018-profile-map"
import { modelCallSkill } from "./0019-model-call-skill"
import { noTrace } from "./0020-no-trace"
import { questionFacts } from "./0021-question-facts"
import { entries } from "./0022-entries"
import { repositoryEntries } from "./0023-repository-entries"
import { noTaskProgress } from "./0024-no-task-progress"
import { noSearchTemplate } from "./0025-no-search-template"
import { stageChanges } from "./0026-stage-changes"
import { messagePages } from "./0027-message-pages"
import { trimmedJobs } from "./0028-trimmed-jobs"
import { jobGroups } from "./0029-job-groups"
import { shortKeys } from "./0030-short-keys"
import { repositoryPlaces } from "./0031-repository-places"
import { retrievalUse } from "./0032-retrieval-use"
import { remotiveReopened } from "./0033-remotive-reopened"
import { gapFacts } from "./0034-gap-facts"
import { canApply } from "./0035-can-apply"
import { addedJobs } from "./0036-added-jobs"

export const migrations: Migration[] = [
  initial,
  modelCalls,
  boards,
  oneGeneralThread,
  learning,
  interviewPrep,
  taskThread,
  messageParts,
  siteBoards,
  oneRunningTask,
  severalChats,
  jobRankReview,
  jobApplications,
  jobFeedback,
  oldSearch,
  taskResult,
  jobThreads,
  profileMap,
  modelCallSkill,
  noTrace,
  questionFacts,
  entries,
  repositoryEntries,
  noTaskProgress,
  noSearchTemplate,
  stageChanges,
  messagePages,
  trimmedJobs,
  jobGroups,
  shortKeys,
  repositoryPlaces,
  retrievalUse,
  remotiveReopened,
  gapFacts,
  canApply,
  addedJobs,
]
