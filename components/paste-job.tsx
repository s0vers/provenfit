"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { PenLineIcon } from "lucide-react"

import { FileDrop, postingFiles } from "@/components/profile/file-drop"
import { TaskProgress } from "@/components/task-progress"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Spinner } from "@/components/ui/spinner"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { useTask } from "@/hooks/use-task"

type Mode = "link" | "text" | "file"

/** `live` is a paste task already running, so coming back to the page follows it to its application. */
export function PasteJob({ live }: { live: string | null }) {
  const router = useRouter()
  const [mode, setMode] = useState<Mode>("link")
  const [url, setUrl] = useState("")
  const [text, setText] = useState("")
  const [file, setFile] = useState<File | null>(null)
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [taskId, setTaskId] = useState(live)
  const task = useTask(taskId)
  const running = starting || task.status === "running"
  const ready =
    mode === "link"
      ? url.trim() !== ""
      : mode === "text"
        ? text.trim() !== ""
        : file !== null

  const applicationId =
    task.status === "done"
      ? (task.result as { applicationId?: string } | null)?.applicationId
      : undefined
  useEffect(() => {
    if (applicationId) router.push(`/applications/${applicationId}`)
  }, [applicationId, router])

  /** Starts a paste, or follows the one already running on this posting: the server answers 409 with its id. */
  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (!ready || running) return
    const body = new FormData()
    if (mode === "link") body.append("url", url.trim())
    else if (mode === "text") body.append("text", text)
    else if (file) body.append("document", file)
    setError(null)
    setStarting(true)
    try {
      const response = await fetch("/api/applications/paste", {
        method: "POST",
        body,
      })
      const data = await response.json().catch(() => ({}))
      if (typeof data.taskId !== "string")
        throw new Error(
          data.error ?? `That failed with HTTP ${response.status}`
        )
      setTaskId(data.taskId)
    } catch (error) {
      setError((error as Error).message)
    } finally {
      setStarting(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Tailor for a job you found</CardTitle>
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
              <AlertDescription className="whitespace-pre-line">
                {error}
              </AlertDescription>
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
          </div>
          {taskId && <TaskProgress task={task} />}
        </form>
      </CardContent>
    </Card>
  )
}
