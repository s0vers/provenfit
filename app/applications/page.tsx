import type { Metadata } from "next"
import Link from "next/link"
import { connection } from "next/server"
import { DownloadIcon, FileTextIcon } from "lucide-react"

import {
  ApplicationStatusSelect,
  statusLabels,
} from "@/components/application-status"
import { PageHeader } from "@/components/page-header"
import { PasteJob } from "@/components/paste-job"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { applicationStatuses } from "@/lib/domain"
import { formatDate } from "@/lib/format"
import { store } from "@/lib/store"

export const metadata: Metadata = { title: "Applications" }

export default async function ApplicationsPage() {
  await connection()
  const applications = await store.applications()
  const postings = await store.postingChecks(applications.map((a) => a.job.id))
  const counts = applicationStatuses.map((s) => ({
    status: s,
    n: applications.filter((a) => (a.status ?? "draft") === s).length,
  }))

  return (
    <>
      <PageHeader
        title="Applications"
        description="Every cover letter and tailored resume Provenfit has written, and where each one stands. Edit a letter before you send it; the PDF follows your edits."
      />
      <PasteJob />
      {applications.length ? (
        <>
          <div className="flex flex-wrap gap-1.5">
            {counts.map(({ status, n }) => (
              <Badge
                key={status}
                variant={n ? "secondary" : "outline"}
                className="tabular-nums"
              >
                {statusLabels[status]} {n}
              </Badge>
            ))}
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {applications.map((app) => (
              <Card key={app.id}>
                <CardHeader>
                  <CardTitle className="line-clamp-2">
                    {app.job.title}
                  </CardTitle>
                  <CardDescription>
                    {app.job.company} · written {formatDate(app.createdAt)}
                    {app.editedAt && " · edited"}
                    {app.job.source === "pasted" && " · added by you"}
                    {postings.get(app.job.id)?.status === "closed" &&
                      " · posting closed"}
                  </CardDescription>
                  {(app.score > 0 || app.ats) && (
                    <CardAction className="flex items-center gap-2">
                      {app.ats && (
                        <Badge
                          variant="outline"
                          className="font-mono tabular-nums"
                          title="Posting keywords found in the resume PDF, plus parse checks"
                        >
                          ATS {app.ats.score}
                        </Badge>
                      )}
                      {app.score > 0 && (
                        <span className="font-mono text-2xl leading-none font-semibold tabular-nums">
                          {app.score}
                        </span>
                      )}
                    </CardAction>
                  )}
                </CardHeader>
                <CardFooter className="flex-wrap gap-2">
                  <Button
                    size="sm"
                    nativeButton={false}
                    render={<Link href={`/applications/${app.id}`} />}
                  >
                    <FileTextIcon data-icon="inline-start" />
                    Review
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    nativeButton={false}
                    render={
                      <a
                        href={`/api/applications/${app.id}/cover-letter.pdf?download`}
                      />
                    }
                  >
                    <DownloadIcon data-icon="inline-start" />
                    Letter
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    nativeButton={false}
                    render={
                      <a
                        href={`/api/applications/${app.id}/resume.pdf?download`}
                      />
                    }
                  >
                    <DownloadIcon data-icon="inline-start" />
                    Resume
                  </Button>
                  <div className="ml-auto">
                    <ApplicationStatusSelect
                      id={app.id}
                      initial={app.status ?? "draft"}
                    />
                  </div>
                </CardFooter>
              </Card>
            ))}
          </div>
        </>
      ) : (
        <Empty className="min-h-[50svh] border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <FileTextIcon />
            </EmptyMedia>
            <EmptyTitle>No applications yet</EmptyTitle>
            <EmptyDescription>
              Paste a job you found above, or run a search. Postings that clear
              your match threshold get a cover letter and resume written
              automatically.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button nativeButton={false} render={<Link href="/search" />}>
              Find jobs
            </Button>
          </EmptyContent>
        </Empty>
      )}
    </>
  )
}
