import type { Metadata } from "next"
import Link from "next/link"
import { connection } from "next/server"
import { ArchiveIcon, DownloadIcon, FileTextIcon } from "lucide-react"

import { ApplicationStatusSelect } from "@/components/application-status"
import { ArchiveApplication } from "@/components/archive-application"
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
  const counts = applicationStatuses.map((s) => ({
    status: s,
    n: applications.filter((a) => (a.status ?? "draft") === s).length,
  }))

  return (
    <>
      <PageHeader title="Applications" />
      <PasteJob live={paste?.id ?? null} />
      {applications.length || archivedCount ? (
        <>
          <div className="flex flex-wrap items-center gap-1.5">
            {counts.map(({ status, n }) => (
              <Badge
                key={status}
                variant={n ? "secondary" : "outline"}
                className="tabular-nums"
              >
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
        <Empty className="min-h-[50svh] border">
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
