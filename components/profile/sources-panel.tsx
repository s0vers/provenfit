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
  description: (kb: KnowledgeBaseView | null) => string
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
    description: (kb) =>
      kb
        ? `Last read: ${kb.resumeFileName || "none"}. A newer resume is merged in: changed roles are updated, new ones added, and nothing it leaves out is removed.`
        : "The model reads it directly, so a PDF exported from any editor works. This starts your knowledge base.",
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
    description: () =>
      "Notes, an exported knowledge base, a log of past applications. Each is split into single facts; anything already known is skipped, and contradictions are flagged.",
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
      {uploads.map((upload) => (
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
  const needsResume = upload.id === "document" && !kb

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
        <CardDescription>
          {needsResume
            ? "Add a resume first, so facts have someone to belong to."
            : upload.description(kb)}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="flex flex-col gap-3">
          <FileDrop
            id={`${upload.id}-file`}
            kind={upload.kind}
            file={file}
            onFile={setFile}
            disabled={pending || needsResume}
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
