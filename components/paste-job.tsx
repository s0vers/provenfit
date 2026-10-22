"use client"

import { useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { PenLineIcon } from "lucide-react"

import { FileDrop, postingFiles } from "@/components/profile/file-drop"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import type { PasteEvent } from "@/lib/domain"
import { readNdjson } from "@/lib/ndjson"

type Mode = "link" | "text" | "file"

export function PasteJob() {
  const router = useRouter()
  const [mode, setMode] = useState<Mode>("link")
  const [url, setUrl] = useState("")
  const [text, setText] = useState("")
  const [file, setFile] = useState<File | null>(null)
  const [stage, setStage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Aborted on unmount so a stream still running cannot route away from the page the user moved to.
  const unmount = useRef<AbortController | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    unmount.current = controller
    return () => controller.abort()
  }, [])
  const running = stage !== null
  const ready =
    mode === "link"
      ? url.trim() !== ""
      : mode === "text"
        ? text.trim() !== ""
        : file !== null

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!ready || running) return
    const body = new FormData()
    if (mode === "link") body.append("url", url.trim())
    else if (mode === "text") body.append("text", text)
    else if (file) body.append("document", file)
    setError(null)
    setStage("Sending the posting")
    const signal = unmount.current?.signal
    try {
      const response = await fetch("/api/applications/paste", {
        method: "POST",
        body,
        signal,
      })
      if (!response.ok || !response.body) {
        const data = await response.json().catch(() => ({}))
        throw new Error(
          data.error ?? `That failed with HTTP ${response.status}`
        )
      }
      let applicationId: string | null = null
      await readNdjson(
        response,
        (raw) => {
          const event = raw as PasteEvent
          if (event.type === "stage") setStage(event.detail)
          if (event.type === "error") throw new Error(event.message)
          if (event.type === "done") applicationId = event.applicationId
        },
        signal
      )
      if (signal?.aborted) return
      if (applicationId) return router.push(`/applications/${applicationId}`)
      throw new Error(
        "The connection closed before the letter was written. Try again."
      )
    } catch (error) {
      if (signal?.aborted) return
      setError((error as Error).message)
      setStage(null)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Tailor for a job you found</CardTitle>
        <CardDescription>
          Found a posting somewhere else? Give Provenfit the link, the text, or
          a saved copy. It reviews your fit and writes a cover letter and resume
          grounded in your facts, the same as for a search match.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Tabs
            value={mode}
            onValueChange={(value) => setMode(value as Mode)}
            className="gap-4"
          >
            <TabsList>
              <TabsTrigger value="link" disabled={running}>
                Link
              </TabsTrigger>
              <TabsTrigger value="text" disabled={running}>
                Text
              </TabsTrigger>
              <TabsTrigger value="file" disabled={running}>
                File
              </TabsTrigger>
            </TabsList>
            <TabsContent value="link">
              <Field>
                <FieldLabel htmlFor="paste-url">Posting link</FieldLabel>
                <Input
                  id="paste-url"
                  type="url"
                  placeholder="https://"
                  value={url}
                  disabled={running}
                  onChange={(e) => setUrl(e.target.value)}
                />
              </Field>
            </TabsContent>
            <TabsContent value="text">
              <Field>
                <FieldLabel htmlFor="paste-text">Posting text</FieldLabel>
                <Textarea
                  id="paste-text"
                  rows={8}
                  placeholder="Paste the whole posting: title, company, requirements, and location."
                  value={text}
                  disabled={running}
                  onChange={(e) => setText(e.target.value)}
                />
              </Field>
            </TabsContent>
            <TabsContent value="file">
              <FileDrop
                id="paste-file"
                kind={postingFiles}
                file={file}
                onFile={setFile}
                disabled={running}
              />
            </TabsContent>
          </Tabs>
          {error && (
            <Alert variant="destructive">
              <AlertTitle>No letter this time</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="submit"
              variant={ready ? "signal" : "outline"}
              size="lg"
              disabled={!ready || running}
            >
              {running ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <PenLineIcon data-icon="inline-start" />
              )}
              Write letter and resume
            </Button>
            {running && (
              <p className="text-sm text-muted-foreground" aria-live="polite">
                {stage}. This takes a minute or two.
              </p>
            )}
          </div>
        </form>
      </CardContent>
    </Card>
  )
}
