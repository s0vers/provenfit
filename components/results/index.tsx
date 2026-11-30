import { NodeCard } from "@/components/memory/node-card"
import type { SkillResult } from "@/lib/skills/results"

import { AtsCheckCard } from "./ats"
import { ConnectGithubCard } from "./connect-github"
import { ConnectModelCard } from "./connect-model"
import { DailySearchCard } from "./daily"
import { DocumentCard } from "./document"
import { ImportGithubCard } from "./github"
import { InterviewPrepCard, TrackApplicationCard } from "./interview"
import { ImportDocumentCard } from "./import-document"
import { FindJobsCard, PickJobsCard, ReadPostingCard } from "./jobs"
import { AskGapsCard, LearnFromFeedbackCard, ReevaluateCard } from "./learning"
import { ProposeSearchCard } from "./propose-search"
import { ReviewJobCard } from "./review"

export function ResultCard({ result }: { result: SkillResult }) {
  switch (result.kind) {
    case "import_document":
      return <ImportDocumentCard result={result} />
    case "import_github":
      return <ImportGithubCard result={result} />
    case "connect_github":
      return <ConnectGithubCard result={result} />
    case "connect_model":
      return <ConnectModelCard result={result} />
    case "find_jobs":
      return <FindJobsCard result={result} />
    case "propose_search":
      return <ProposeSearchCard result={result} />
    case "pick_jobs":
      return <PickJobsCard result={result} />
    case "read_posting":
      return <ReadPostingCard result={result} />
    case "learn_from_feedback":
      return <LearnFromFeedbackCard result={result} />
    case "ask_gaps":
      return <AskGapsCard result={result} />
    case "reevaluate":
      return <ReevaluateCard result={result} />
    case "daily_search":
      return <DailySearchCard result={result} />
    case "track_application":
      return <TrackApplicationCard result={result} />
    case "interview_prep":
      return <InterviewPrepCard result={result} />
    case "review_job":
      return <ReviewJobCard result={result} />
    case "ats_check":
      return <AtsCheckCard result={result} />
    case "build_resume":
    case "build_cv":
    case "write_cover_letter":
      return <DocumentCard result={result} />
    case "map_node":
      return <NodeCard result={result} />
  }
}
