import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { connection } from "next/server"
import { Suspense } from "react"
import {
  ArrowLeftIcon,
  CircleSlashIcon,
  DownloadIcon,
  ExternalLinkIcon,
} from "lucide-react"

import { ApplicationView } from "@/components/application-view"
import { PageHeader } from "@/components/page-header"
import { PostingRecheck } from "@/components/posting-recheck"
import { ResumePreview } from "@/components/resume-preview"
import { SourceCredit } from "@/components/source-credit"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { formatDate } from "@/lib/format"
import { store } from "@/lib/store"
import { liveTask } from "@/lib/tasks"
import { toView } from "@/lib/views"

export const metadata: Metadata = { title: "Application" }

export default async function ApplicationPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  await connection()
  const { id } = await params
  // First, so an edit whose process died is failed before the page shows it running.
  const live = await liveTask(`application:${id}`)
  const [application, kb] = await Promise.all([
    store.application(id),
    store.knowledgeBase(),
  ])
  if (!application || !kb) notFound()
  const posting = (await store.postingChecks([application.job.id])).get(
    application.job.id
  )
  const closed = posting?.status === "closed"
  const { job } = application

  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        className="self-start"
        nativeButton={false}
        render={<Link href="/applications" />}
      >
        <ArrowLeftIcon data-icon="inline-start" />
        All applications
      </Button>
      <PageHeader
        title={application.job.title}
        meta={[job.company, job.location].filter(Boolean).join(" · ")}
      >
        <SourceCredit job={job} />
        {job.url && (
          <Button
            variant="outline"
            nativeButton={false}
            render={<a href={job.url} target="_blank" rel="noreferrer" />}
          >
            <ExternalLinkIcon data-icon="inline-start" />
            {closed ? "Posting (closed)" : "Posting"}
          </Button>
        )}
        <Button
          nativeButton={false}
          render={
            <a
              href={`/api/applications/${application.id}/resume.pdf?download`}
            />
          }
        >
          <DownloadIcon data-icon="inline-start" />
          Resume PDF
        </Button>
      </PageHeader>
      {job.url && <PostingRecheck jobId={job.id} status={posting?.status} />}
      {closed && (
        <Alert>
          <CircleSlashIcon />
          <AlertTitle>This posting has closed</AlertTitle>
          <AlertDescription>
            {application.job.company} no longer lists it. Checked{" "}
            {formatDate(posting.checkedAt)}.
          </AlertDescription>
        </Alert>
      )}
      <ApplicationView
        application={application}
        chunks={toView(kb).chunks}
        profileBuiltAt={kb.builtAt}
        name={kb.profile.name}
        live={live ? { id: live.id, kind: live.kind } : null}
        resume={
          <Suspense fallback={<Skeleton className="h-[60svh] w-full" />}>
            <ResumePreview kb={kb} application={application} />
          </Suspense>
        }
      />
    </>
  )
}
