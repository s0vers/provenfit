import type { Metadata } from "next"
import Link from "next/link"
import { connection } from "next/server"
import { ArchiveIcon, DownloadIcon, FileTextIcon } from "lucide-react"

import { AddJob } from "@/components/add-job"
import { ApplicationStatusSelect } from "@/components/application-status"
import { ArchiveApplication } from "@/components/archive-application"
import { PageHeader } from "@/components/page-header"
import { PasteJob } from "@/components/paste-job"
import { SourceCredit } from "@/components/source-credit"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { applicationStatuses, applicationStatusLabels } from "@/lib/domain"
import { formatDate } from "@/lib/format"
import { store } from "@/lib/store"
import { liveTasks } from "@/lib/tasks/follow"

export const metadata: Metadata = { title: "Applications" }

export default async function ApplicationsPage({
  searchParams,
}: {
  searchParams: Promise<{ archived?: string }>
}) {
  await connection()
  const showArchived = "archived" in (await searchParams)
  // First, so a paste whose process died is failed before the page follows it.
  const paste = (await liveTasks()).findLast((t) => t.kind === "paste")
  const all = await store.applications()
  const archivedCount = all.filter((a) => a.archivedAt).length
  const applications = all.filter((a) => !a.archivedAt === !showArchived)
  const postings = await store.postingChecks(applications.map((a) => a.job.id))
  const counts = applicationStatuses
    .map((s) => ({
      status: s,
      n: applications.filter((a) => (a.status ?? "draft") === s).length,
    }))
    .filter(({ n }) => n > 0)
  // With nothing written yet the form is the page; after that the list is, and the form waits behind a button.
  const formFirst = !showArchived && applications.length === 0

  return (
    <>
      <PageHeader title="Applications">
        {!formFirst && <AddJob live={paste?.id ?? null} />}
      </PageHeader>
      {formFirst && (
        <Card>
          <CardHeader>
            <CardTitle>Tailor for a job you found</CardTitle>
          </CardHeader>
          <CardContent>
            <PasteJob live={paste?.id ?? null} />
          </CardContent>
        </Card>
      )}
      {applications.length || archivedCount ? (
        <>
          <div className="flex flex-wrap items-center gap-1.5">
            {counts.map(({ status, n }) => (
              <Badge key={status} variant="secondary" className="tabular-nums">
                {applicationStatusLabels[status]} {n}
              </Badge>
            ))}
            {(archivedCount > 0 || showArchived) && (
              <Button
                size="xs"
                variant="ghost"
                className="ml-auto tabular-nums"
                nativeButton={false}
                render={
                  <Link
                    href={
                      showArchived ? "/applications" : "/applications?archived"
                    }
                  />
                }
              >
                <ArchiveIcon data-icon="inline-start" />
                {showArchived ? "Active" : `Archived ${archivedCount}`}
              </Button>
            )}
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {applications.map((app) => (
              <Card key={app.id} className="group relative">
                <CardHeader>
                  <CardTitle className="line-clamp-2">
                    <Link
                      href={`/applications/${app.id}`}
                      className="rounded-sm outline-none group-hover:underline after:absolute after:inset-0 after:content-[''] focus-visible:ring-[3px] focus-visible:ring-ring/50"
                    >
                      {app.job.title}
                    </Link>
                  </CardTitle>
                  <CardDescription>
                    {app.job.company} · written {formatDate(app.createdAt)}
                    {app.editedAt && " · edited"}
                    {app.job.source === "pasted" && " · added by you"}
                    {postings.get(app.job.id)?.status === "closed" &&
                      " · posting closed"}
                  </CardDescription>
                  <SourceCredit job={app.job} />
                  {(app.score > 0 || app.ats) && (
                    <CardAction className="flex items-center gap-2">
                      {app.score > 0 && (
                        <Badge
                          variant="outline"
                          className="font-mono tabular-nums"
                        >
                          Fit {app.score}
                        </Badge>
                      )}
                      {app.ats && (
                        <Badge
                          variant="outline"
                          className="font-mono tabular-nums"
                          title="Posting keywords found in the resume PDF, plus parse checks"
                        >
                          ATS {app.ats.score}
                        </Badge>
                      )}
                    </CardAction>
                  )}
                </CardHeader>
                <CardFooter className="relative flex-wrap gap-2">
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
                  <div className="ml-auto flex items-center gap-1">
                    <ApplicationStatusSelect
                      id={app.id}
                      initial={app.status ?? "draft"}
                    />
                    <ArchiveApplication
                      id={app.id}
                      archived={Boolean(app.archivedAt)}
                    />
                  </div>
                </CardFooter>
              </Card>
            ))}
          </div>
        </>
      ) : (
        <Empty className="flex-none p-4">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <FileTextIcon />
            </EmptyMedia>
            <EmptyTitle>No applications yet</EmptyTitle>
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
