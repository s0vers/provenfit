import { ProofStrip } from "@/components/proof"
import { Badge } from "@/components/ui/badge"
import { stageNames, type Stage } from "@/lib/applications/stages"
import type { Status } from "@/lib/jobs/requirement"
import { cn } from "@/lib/utils"

/**
 * What a job's chat shows of its job beside the title, as in the mockup: the proof strip, how much is proven, and
 * where the application stands. The title, company and place are the header's own title and line under it.
 */
export function JobHeaderMarks({ proof, stage }: { proof: Status[] | null; stage: Stage | null }) {
  const proven = proof?.filter((status) => status === "proven").length ?? 0
  return (
    <>
      {proof?.length ? (
        <>
          <ProofStrip proof={proof} large />
          <Badge
            className={cn(
              "tabular-nums",
              proven === proof.length ? "bg-proof-wash text-proof" : "bg-open-wash text-open-ink",
            )}
          >
            Proven {proven} of {proof.length}
          </Badge>
        </>
      ) : null}
      <Badge variant="secondary">
        {stage ? stageNames[stage] : proof ? "Reviewed" : "Not reviewed"}
      </Badge>
    </>
  )
}
