"use client"

import { DownloadIcon, PencilLineIcon } from "lucide-react"

import { CopyLetterButton } from "@/components/application/copy-letter-button"
import { LetterEditor } from "@/components/application/letter-editor"
import type { LetterEditing } from "@/components/application/use-letter-draft"
import { ChunkChip } from "@/components/chunk-chip"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import type { Application, Chunk } from "@/lib/domain"
import { formatDate } from "@/lib/format"

/** The cover letter with the facts each paragraph cites, and its copy, edit and PDF actions. */
export function LetterCard({
  application,
  chunks,
  name,
  letter,
}: {
  application: Application
  chunks: Map<string, Chunk>
  name: string
  letter: LetterEditing
}) {
  const { draft } = letter
  const { coverLetter } = application.docs

  return (
    <Card className="min-w-0 lg:col-span-2">
      <CardHeader>
        <CardTitle>Cover letter</CardTitle>
        {!draft && application.editedAt && (
          <CardDescription>
            Edited {formatDate(application.editedAt)}
          </CardDescription>
        )}
        {!draft && (
          <CardAction className="flex gap-2">
            <CopyLetterButton letter={coverLetter} name={name} />
            <Button size="sm" variant="outline" onClick={letter.edit}>
              <PencilLineIcon data-icon="inline-start" />
              Edit
            </Button>
            <Button
              size="sm"
              variant="outline"
              nativeButton={false}
              render={
                <a
                  href={`/api/applications/${application.id}/cover-letter.pdf?download&v=${application.editedAt ?? ""}`}
                />
              }
            >
              <DownloadIcon data-icon="inline-start" />
              PDF
            </Button>
          </CardAction>
        )}
      </CardHeader>
      {draft ? (
        <LetterEditor
          draft={draft}
          setDraft={letter.setDraft}
          saving={letter.saving}
          save={letter.save}
          cancel={letter.cancel}
        />
      ) : (
        <CardContent className="flex flex-col gap-5 text-sm leading-relaxed">
          <p>{coverLetter.greeting}</p>
          {coverLetter.paragraphs.map((p, i) => (
            <div key={i} className="flex flex-col gap-2">
              <p className="text-pretty">{p.text}</p>
              {p.citations.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {p.citations.map((id) => (
                    <ChunkChip key={id} id={id} chunks={chunks} />
                  ))}
                </div>
              )}
            </div>
          ))}
          <p>
            {coverLetter.closing}
            <br />
            {name}
          </p>
        </CardContent>
      )}
    </Card>
  )
}
