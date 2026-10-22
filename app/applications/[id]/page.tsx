import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { connection } from "next/server"
import {
  ArrowLeftIcon,
  CircleSlashIcon,
  DownloadIcon,
  ExternalLinkIcon,
} from "lucide-react"

import { ApplicationView } from "@/components/application-view"
import { PageHeader } from "@/components/page-header"
import { PostingRecheck } from "@/components/posting-recheck"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { formatDate } from "@/lib/format"
import { store } from "@/lib/store"
import { toView } from "@/lib/views"

export const metadata: Metadata = { title: "Application" }

export default async function ApplicationPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  await connection()
  const { id } = await params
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
        description={`${[job.company, job.location].filter(Boolean).join(" · ")}. Hover a citation to see the part of your profile a sentence is grounded in.`}
      >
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
            {application.job.company} no longer lists it (checked{" "}
            {formatDate(posting.checkedAt)}). The draft stays here in case the
            role reopens or you want to reuse the letter.
          </AlertDescription>
        </Alert>
      )}
      <ApplicationView
        application={application}
        chunks={toView(kb).chunks}
        name={kb.profile.name}
      />
    </>
  )
}
