"use client"

import { useState } from "react"
import { FilePlus2Icon, GitMergeIcon } from "lucide-react"

import {
  documentFiles,
  FileDrop,
  resumeFiles,
  type FileDropKind,
} from "@/components/profile/file-drop"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import type { ChangeSummary } from "@/lib/domain"
import { describeChanges } from "@/lib/format"
import type { KnowledgeBaseView } from "@/lib/views"

type Upload = {
  id: string
  kind: FileDropKind
  endpoint: string
  field: string
  title: string
  current?: (kb: KnowledgeBaseView) => string
  action: string
  working: string
  icon: typeof GitMergeIcon
}

const uploads: Upload[] = [
  {
    id: "resume",
    kind: resumeFiles,
    endpoint: "/api/profile",
    field: "resume",
    title: "Resume",
    current: (kb) => kb.resumeFileName,
    action: "Merge into my facts",
    working: "Reading and merging",
    icon: GitMergeIcon,
  },
  {
    id: "document",
    kind: documentFiles,
    endpoint: "/api/knowledge/documents",
    field: "document",
    title: "Notes and documents",
    action: "Import facts",
    working: "Extracting facts",
    icon: FilePlus2Icon,
  },
]

export function SourcesPanel({
  kb,
  onChanged,
}: {
  kb: KnowledgeBaseView | null
  onChanged: (kb: KnowledgeBaseView | null) => void
}) {
  return (
    <div className="flex flex-col gap-4">
      {uploads
        .filter((upload) => kb || upload.id === "resume")
        .map((upload) => (
          <UploadCard
            key={upload.id}
            upload={upload}
            kb={kb}
            onChanged={onChanged}
          />
        ))}
    </div>
  )
}

function UploadCard({
  upload,
  kb,
  onChanged,
}: {
  upload: Upload
  kb: KnowledgeBaseView | null
  onChanged: (kb: KnowledgeBaseView | null) => void
}) {
  const [file, setFile] = useState<File | null>(null)
  const [pending, setPending] = useState(false)
  const current = kb && upload.current?.(kb)

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!file || pending) return
    const body = new FormData()
    body.append(upload.field, file)
    setPending(true)
    try {
      const response = await fetch(upload.endpoint, { method: "POST", body })
      const data = (await response.json()) as {
        kb: KnowledgeBaseView | null
        summary: ChangeSummary
        error?: string
      }
      if (!response.ok) throw new Error(data.error ?? "That upload failed.")
      onChanged(data.kb)
      setFile(null)
      toast.add({
        title: `${file.name} is in`,
        description: describeChanges(data.summary),
        type: "success",
      })
    } catch (error) {
      toast.add({
        title: "Something went wrong",
        description: (error as Error).message,
        type: "error",
      })
    } finally {
      setPending(false)
    }
  }

  const Icon = upload.icon
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle>{upload.title}</CardTitle>
        {current && <CardDescription>Last read: {current}</CardDescription>}
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="flex flex-col gap-3">
          <FileDrop
            id={`${upload.id}-file`}
            kind={upload.kind}
            file={file}
            onFile={setFile}
            disabled={pending}
          />
          <Button
            type="submit"
            variant={file ? "signal" : "outline"}
            size="lg"
            disabled={!file || pending}
            className="self-start"
          >
            {pending ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <Icon data-icon="inline-start" />
            )}
            {pending ? upload.working : upload.action}
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}
