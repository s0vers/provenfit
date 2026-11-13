import Link from "next/link"
import { connection } from "next/server"

import { moveApplication } from "@/app/actions"
import { StageSelect } from "@/components/applications/stage-select"
import { ProofCount, ProofStrip } from "@/components/proof"
import { jobPath } from "@/components/results/job-actions"
import { Group, Page } from "@/components/shell/page"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { listApplications, type Application } from "@/lib/applications"
import { pdfPath, type DocumentKind } from "@/lib/applications/document"
import { stageNames, stages } from "@/lib/applications/stages"

export const metadata = { title: "Applications · Provenfit" }

const stageItems = stages.map((stage) => ({ value: stage, label: stageNames[stage] }))

const documentNames: Record<DocumentKind, string> = {
  resume: "Resume",
  cv: "CV",
  cover_letter: "Cover letter",
}

function ApplicationCard({ application }: { application: Application }) {
  const { jobId, search, title, company, stage, written, proof, hasPrep, stale } = application
  return (
    <li className="rounded-card bg-card p-5 shadow-card">
      <div className="flex items-center gap-3">
        <Link
          href={jobPath(search, jobId)}
          className="min-w-0 flex-1 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <h3 className="truncate text-sm font-medium">{title}</h3>
          <p className="truncate text-[13px] text-muted-foreground">{company}</p>
        </Link>
        {proof?.length ? (
          <>
            <ProofStrip proof={proof} />
            <ProofCount proof={proof} />
          </>
        ) : null}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {written.map((kind) => (
          <Button
            key={kind}
            size="sm"
            variant="secondary"
            nativeButton={false}
            render={<a href={pdfPath(search, jobId, kind)} target="_blank" rel="noreferrer" />}
          >
            {documentNames[kind]}
          </Button>
        ))}
        {stale && <Badge variant="outline">Facts changed since it was written</Badge>}
        {hasPrep && <Badge variant="outline">Interview prep ready</Badge>}
        <StageSelect
          stage={stage}
          stages={stageItems}
          move={moveApplication.bind(null, search, jobId)}
        />
      </div>
    </li>
  )
}

/** Every job the user has written for or is tracking, grouped by where it stands. */
export default async function Applications() {
  await connection()
  const applications = await listApplications()
  // The stages furthest along come first: an interview needs attention before a draft does.
  const order = [...stages].reverse().filter((stage) => stage !== "rejected")

  return (
    <Page current="applications" title="Applications" wide>
      {applications.length === 0 && (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>No applications yet</EmptyTitle>
            <EmptyDescription>
              A job appears here once you ask for a resume or cover letter for it, or tell Provenfit
              you applied.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
      {[...order, "rejected" as const].map((stage) => {
        const here = applications.filter((application) => application.stage === stage)
        if (!here.length) return null
        return (
          <Group key={stage} title={stageNames[stage]}>
            <ul className="flex flex-col gap-2.5">
              {here.map((application) => (
                <ApplicationCard
                  key={`${application.search}:${application.jobId}`}
                  application={application}
                />
              ))}
            </ul>
          </Group>
        )
      })}
    </Page>
  )
}
