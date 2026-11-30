import { notFound } from "next/navigation"
import { connection } from "next/server"
import { z } from "zod"

import { moveApplication } from "@/app/actions"
import { StageSelect } from "@/components/applications/stage-select"
import { JobActions } from "@/components/results/job-actions"
import { trimmedNotice } from "@/components/results/job-path"
import { ReviewJobCard } from "@/components/results/review"
import { Group, Page } from "@/components/shell/page"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent } from "@/components/ui/card"
import { documentNames, pdfPath } from "@/lib/applications/document"
import { stageNames, stages } from "@/lib/applications/stages"
import { jobById } from "@/lib/jobs/job"
import { ButtonLink } from "@/components/button-link"

export const metadata = { title: "Job · Provenfit" }

const stageItems = stages.map((stage) => ({ value: stage, label: stageNames[stage] }))

export default async function Job({ params }: { params: Promise<{ jobId: string }> }) {
  await connection()
  const { jobId } = await params
  if (!z.uuid().safeParse(jobId).success) notFound()
  const found = await jobById(jobId)
  if (!found) notFound()
  const { job, review, reviewStale, stage, written, hasPrep, note, searches, trimmed } = found

  return (
    <Page
      current="jobs"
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
        <ButtonLink variant="ghost" size="sm" href="/jobs">
          ← Jobs
        </ButtonLink>
        {searches.map((name) => (
          <Badge key={name} variant="secondary">
            {name}
          </Badge>
        ))}
        {note && <Badge variant="outline">{note}</Badge>}
        {reviewStale && <Badge variant="outline">Your facts changed since this review</Badge>}
        {hasPrep && <Badge variant="outline">Interview prep ready</Badge>}
        <StageSelect
          stage={stage ?? "reviewed"}
          stages={stageItems}
          move={moveApplication.bind(null, job.id)}
        />
      </div>

      <Group title="Do next">
        {trimmed ? (
          <Card>
            <CardContent className="text-sm text-muted-foreground">{trimmedNotice}</CardContent>
          </Card>
        ) : (
          <JobActions
            job={{ id: job.id, title: job.title, company: job.company }}
            reviewed={review !== null}
          />
        )}
      </Group>

      {written.length > 0 && (
        <Group title="Written for this job">
          <div className="flex flex-wrap gap-2">
            {written.map((kind) => (
              <ButtonLink
                key={kind}
                size="sm"
                variant="secondary"
                href={pdfPath(job.id, kind)}
                external
              >
                {documentNames[kind]} (PDF)
              </ButtonLink>
            ))}
          </div>
        </Group>
      )}

      {(review || !trimmed) && (
        <Group title="What matches and what does not">
          {review ? (
            <ReviewJobCard
              result={{
                kind: "review_job",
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
      )}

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
