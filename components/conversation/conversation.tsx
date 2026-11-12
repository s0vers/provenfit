"use client"

import {
  AssistantRuntimeProvider,
  useExternalStoreRuntime,
  type AppendMessage,
  type AttachmentAdapter,
  type ThreadMessageLike,
  type ToolCallMessagePartComponent,
} from "@assistant-ui/react"
import { useRouter } from "next/navigation"
import { useEffect, useMemo, useRef, useState } from "react"

import { retryReply, sendMessage, stopWork, uploadDocument, type Sent } from "@/app/actions"
import { Thread } from "@/components/assistant-ui/elements/thread.aui"
import { ResultCard } from "@/components/results"
import { Alert, AlertAction, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { skillResult } from "@/lib/skills/results"
import type { Message as Stored } from "@/lib/threads"
import type { TaskEvent } from "@/lib/worker/tasks"

// What the agent is doing, by the name of the tool or skill it is running.
const steps: Record<string, string> = {
  ask_gaps: "Finding open questions",
  ats_check: "Running the ATS check",
  build_cv: "Writing the CV",
  build_resume: "Writing the resume",
  connect_board: "Connecting the board",
  daily_search: "Running your searches",
  fetch_page: "Reading the page",
  find_jobs: "Searching the boards",
  import_document: "Reading what you shared",
  import_github: "Reading your GitHub",
  interview_prep: "Preparing for the interview",
  learn_from_feedback: "Noting your feedback",
  make_pdf: "Making the PDF",
  pick_jobs: "Ranking the jobs",
  read_posting: "Reading the posting",
  reevaluate: "Refreshing the reviews",
  retrieve: "Checking your facts",
  review_job: "Reviewing the job",
  scrape: "Reading the page",
  search_jobs: "Searching the boards",
  track_application: "Updating the application",
  write_cover_letter: "Writing the cover letter",
}

// Ways in for someone looking at an empty conversation. Each is sent as if typed.
const suggestions = [
  { prompt: "What do you know about me?" },
  { prompt: "Find jobs for me" },
  { prompt: "Review a job I found" },
  { prompt: "What can you do?" },
]

/**
 * How a skill shows in the conversation. A finished skill is its result card, the same card the pages use.
 * One still running is a line saying what the agent is doing.
 */
const SkillPart: ToolCallMessagePartComponent = ({ toolName, result }) => {
  const finished = skillResult.safeParse(result)
  if (finished.success)
    return (
      <div className="my-2.5">
        <ResultCard result={finished.data} />
      </div>
    )
  return (
    <p role="status" className="shimmer text-[13px] text-muted-foreground">
      {steps[toolName] ?? "Working"}
    </p>
  )
}

const components = { ToolFallback: SkillPart }

type Shown = Pick<Stored, "id" | "role" | "text" | "result">

/**
 * Our stored messages as assistant-ui reads them. A skill's card and the sentence after it are stored as two
 * messages; they are shown as one reply, so the agent speaks once per turn.
 */
function toThread(
  messages: Shown[],
  working: { text: string; step: string | null } | null,
): ThreadMessageLike[] {
  const thread: ThreadMessageLike[] = []
  const parts = new Map<
    ThreadMessageLike,
    Exclude<ThreadMessageLike["content"], string>[number][]
  >()
  const reply = (id: string) => {
    const last = thread.at(-1)
    if (last?.role === "assistant") return parts.get(last)!
    const content: Exclude<ThreadMessageLike["content"], string>[number][] = []
    const message: ThreadMessageLike = { id, role: "assistant", content }
    parts.set(message, content)
    thread.push(message)
    return content
  }
  for (const message of messages) {
    if (message.role === "user") {
      thread.push({ id: message.id, role: "user", content: [{ type: "text", text: message.text }] })
      continue
    }
    const content = reply(message.id)
    if (message.result)
      content.push({
        type: "tool-call",
        toolCallId: message.id,
        toolName: message.result.kind,
        args: {},
        result: message.result,
      })
    if (message.text) content.push({ type: "text", text: message.text })
  }
  if (working) {
    const content = reply("working")
    if (working.step)
      content.push({ type: "tool-call", toolCallId: "step", toolName: working.step, args: {} })
    if (working.text) content.push({ type: "text", text: working.text })
  }
  return thread
}

const idle = { text: "", step: null as string | null }

export function Conversation({
  messages,
  running,
}: {
  messages: Stored[]
  running: string | null
}) {
  const router = useRouter()
  // What the user just sent, shown at once while the server stores it.
  const [sending, setSending] = useState<string | null>(null)
  const [started, setStarted] = useState<Sent>({})
  // Tasks this page has seen end, which must not be followed again.
  const [ended, setEnded] = useState<string[]>([])
  const [progress, setProgress] = useState(idle)
  const [failure, setFailure] = useState<string>()
  // Files chosen in the composer, kept until the message carrying them is sent.
  const files = useRef(new Map<string, File>())

  const task = [started.taskId, running].find((id) => id && !ended.includes(id)) ?? null
  const busy = sending !== null || task !== null

  useEffect(() => {
    if (!task) return
    const events = new EventSource(`/api/tasks/${task}`)
    events.onmessage = (message) => {
      const event = JSON.parse(message.data) as TaskEvent
      if (event.type === "text") setProgress((now) => ({ ...now, text: event.text }))
      else if (event.type === "step") setProgress((now) => ({ ...now, step: event.name }))
      else if (event.type === "saved") router.refresh()
      else {
        // Closed here, or the browser would connect again and be told the same ending.
        events.close()
        setFailure(event.error)
        setEnded((before) => [...before, task])
        setProgress(idle)
        router.refresh()
      }
    }
    return () => events.close()
  }, [task, router])

  const begin = async (shown: string, start: () => Promise<Sent>) => {
    setFailure(undefined)
    setSending(shown)
    try {
      const sent = await start()
      setStarted(sent)
      setFailure(sent.error)
      router.refresh()
    } finally {
      setSending(null)
    }
  }

  const attachments = useMemo<AttachmentAdapter>(
    () => ({
      accept: ".pdf,.txt,.md,application/pdf,text/plain,text/markdown",
      add: async ({ file }) => {
        const id = crypto.randomUUID()
        files.current.set(id, file)
        return {
          id,
          type: "document",
          name: file.name,
          contentType: file.type,
          file,
          status: { type: "requires-action", reason: "composer-send" },
        }
      },
      send: async (attachment) => ({ ...attachment, status: { type: "complete" }, content: [] }),
      remove: async (attachment) => void files.current.delete(attachment.id),
    }),
    [],
  )

  const shown: Shown[] = sending
    ? [...messages, { id: "sending", role: "user", text: sending, result: null }]
    : messages

  const runtime = useExternalStoreRuntime({
    messages: toThread(shown, busy ? progress : null),
    isRunning: busy,
    convertMessage: (message: ThreadMessageLike) => message,
    suggestions,
    adapters: { attachments },
    onNew: async (message: AppendMessage) => {
      const text = message.content
        .flatMap((part) => (part.type === "text" ? [part.text] : []))
        .join("\n")
        .trim()
      // A document is read on its own; anything typed with it is sent as the next message.
      const file = (message.attachments ?? [])
        .map((attachment) => files.current.get(attachment.id))
        .find(Boolean)
      files.current.clear()
      if (file) {
        const data = new FormData()
        data.set("file", file)
        return begin(`Uploaded ${file.name}`, () => uploadDocument({}, data))
      }
      if (!text) return
      const data = new FormData()
      data.set("text", text)
      return begin(text, () => sendMessage({}, data))
    },
    onCancel: async () => {
      if (task) await stopWork(task)
    },
    onReload: async () => begin("", () => retryReply()),
  })

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <div className="flex min-h-0 flex-1 flex-col">
        <Thread components={components} />
        {failure && !busy && (
          <Alert className="mx-auto mb-4 w-[calc(100%-2rem)] max-w-190 rounded-card border-transparent bg-open-wash text-open-ink">
            <AlertDescription className="text-open-ink">{failure}</AlertDescription>
            <AlertAction>
              <Button size="xs" variant="secondary" onClick={() => begin("", () => retryReply())}>
                Try again
              </Button>
            </AlertAction>
          </Alert>
        )}
      </div>
    </AssistantRuntimeProvider>
  )
}
