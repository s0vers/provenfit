import { notFound } from "next/navigation"
import { connection } from "next/server"
import { z } from "zod"

import { moveApplication } from "@/app/actions"
import { StageSelect } from "@/components/applications/stage-select"
import { JobActions } from "@/components/results/job-actions"
import { ReviewJobCard } from "@/components/results/review"
import { Group, Page } from "@/components/shell/page"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent } from "@/components/ui/card"
import { pdfPath, type DocumentKind } from "@/lib/applications/document"
import { stageNames, stages } from "@/lib/applications/stages"
import { matchDetail } from "@/lib/jobs/review"
import { ButtonLink } from "@/components/button-link"

export const metadata = { title: "Job · Provenfit" }

const stageItems = stages.map((stage) => ({ value: stage, label: stageNames[stage] }))
const documentNames: Record<DocumentKind, string> = {
  resume: "Resume",
  cv: "CV",
  cover_letter: "Cover letter",
}

/**
 * One job in one search, on a page of its own: what is proven and what is not, what has been written for it,
 * and everything that can be done with it. A list shows a job in a line; this is where the line leads.
 */
export default async function Job({
  params,
}: {
  params: Promise<{ search: string; jobId: string }>
}) {
  await connection()
  const { search: encoded, jobId } = await params
  const search = decodeURIComponent(encoded)
  if (!z.uuid().safeParse(jobId).success) notFound()
  const found = await matchDetail(search, jobId)
  if (!found) notFound()
  const { job, review, stale, stage, written, hasPrep, note } = found

  return (
    <Page
      current="searches"
      title={job.title}
      detail={[job.company, job.location].filter(Boolean).join(" · ")}
      wide
      actions={
        job.url && (
          <ButtonLink variant="secondary" href={job.url} external>
            Open the posting
          </ButtonLink>
        )
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        <ButtonLink variant="ghost" size="sm" href="/searches">
          ← {search}
        </ButtonLink>
        {note && <Badge variant="outline">{note}</Badge>}
        {stale && <Badge variant="outline">Your facts changed since this review</Badge>}
        {hasPrep && <Badge variant="outline">Interview prep ready</Badge>}
        <StageSelect
          stage={stage ?? "reviewed"}
          stages={stageItems}
          move={moveApplication.bind(null, search, job.id)}
        />
      </div>

      <Group title="Do next">
        <JobActions
          search={search}
          job={{ id: job.id, title: job.title, company: job.company }}
          reviewed={review !== null}
        />
      </Group>

      {written.length > 0 && (
        <Group title="Written for this job">
          <div className="flex flex-wrap gap-2">
            {written.map((kind) => (
              <ButtonLink
                key={kind}
                size="sm"
                variant="secondary"
                href={pdfPath(search, job.id, kind)}
                external
              >
                {documentNames[kind]} (PDF)
              </ButtonLink>
            ))}
          </div>
        </Group>
      )}

      <Group title="What matches and what does not">
        {review ? (
          <ReviewJobCard
            result={{
              kind: "review_job",
              search: "",
              jobId: job.id,
              title: job.title,
              company: job.company,
              location: job.location,
              url: job.url,
              ...review,
            }}
          />
        ) : (
          <Card>
            <CardContent className="text-sm text-muted-foreground">
              Not reviewed yet. A review checks each thing the posting asks for against your facts
              and shows the proof.
            </CardContent>
          </Card>
        )}
      </Group>

      {job.description && (
        <Group title="The posting">
          <Card>
            <CardContent className="text-sm leading-relaxed whitespace-pre-wrap">
              {job.description}
            </CardContent>
          </Card>
        </Group>
      )}
    </Page>
  )
}
