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

import {
  editMessage,
  retryReply,
  sendMessage,
  stopWork,
  uploadDocument,
  type Sent,
} from "@/app/actions"
import { Thread } from "@/components/assistant-ui/elements/thread.aui"
import { ToolFallback } from "@/components/assistant-ui/elements/tool-fallback.aui"
import { ResultCard } from "@/components/results"
import { Alert, AlertAction, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { hideKeys } from "@/lib/ai/connect"
import { pdfPath, type DocumentKind } from "@/lib/applications/document"
import { skillResult, type SkillResult } from "@/lib/skills/results"
import type { Message as Stored } from "@/lib/threads"
import type { TaskEvent } from "@/lib/worker/tasks"

import { isSkill, skillSteps } from "./steps"

// Ways in for someone looking at an empty conversation. Each is sent as if typed.
const suggestions = [
  { prompt: "What do you know about me?" },
  { prompt: "Find jobs for me" },
  { prompt: "Review a job I found" },
  { prompt: "What can you do?" },
]

/**
 * How a call shows in a reply. A finished skill is its result card, the same card the pages use, and a skill
 * still running is a line saying what the agent is doing. Any other tool the agent called is assistant-ui's
 * tool card, which opens to show what was asked and what came back.
 */
const ToolPart: ToolCallMessagePartComponent = (part) => {
  const finished = skillResult.safeParse(part.result)
  if (finished.success)
    return (
      <div className="my-2.5">
        <ResultCard result={finished.data} />
      </div>
    )
  if (isSkill(part.toolName)) return <Step label={skillSteps[part.toolName]} />
  return <ToolFallback {...part} />
}

/**
 * What the agent is doing right now, with how long it has been at it once that is worth saying. A model can
 * take a minute to answer, and a line that only shimmers looks the same working as stuck.
 */
function Step({ label }: { label: string }) {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const tick = setInterval(() => setSeconds((now) => now + 1), 1000)
    return () => clearInterval(tick)
  }, [])
  return (
    <p role="status" className="flex items-baseline gap-2 text-[13px] text-muted-foreground">
      <span className="shimmer">{label}</span>
      {seconds >= 5 && <span className="text-xs tabular-nums opacity-70">{seconds}s</span>}
    </p>
  )
}

const components = { ToolFallback: ToolPart }

type Shown = Pick<Stored, "id" | "role" | "text" | "result" | "tool" | "reasoning" | "file">
type Part = Exclude<ThreadMessageLike["content"], string>[number]

const written: Partial<Record<SkillResult["kind"], { kind: DocumentKind; name: string }>> = {
  build_resume: { kind: "resume", name: "Resume" },
  build_cv: { kind: "cv", name: "CV" },
  write_cover_letter: { kind: "cover_letter", name: "Cover letter" },
}

/** A document a writing skill produced, as a file the user can open or download from the reply. */
function writtenFile(result: SkillResult, origin: string): Part | null {
  const document = written[result.kind]
  if (!document || !("search" in result) || !("jobId" in result)) return null
  return {
    type: "file",
    mimeType: "application/pdf",
    filename: `${document.name} for ${result.company}.pdf`,
    data: new URL(pdfPath(result.search, result.jobId, document.kind), origin).href,
  }
}

type Working = { text: string; reasoning: string; step: string | null }

/**
 * Our stored messages as assistant-ui reads them. Everything the agent did in one turn (the tools it called,
 * its reasoning, a skill's card, the sentence after it) is stored as separate messages and shown as one reply,
 * so the agent speaks once per turn.
 */
function toThread(messages: Shown[], working: Working | null, origin: string): ThreadMessageLike[] {
  const thread: ThreadMessageLike[] = []
  const parts = new Map<ThreadMessageLike, Part[]>()
  const reply = (id: string) => {
    const last = thread.at(-1)
    if (last?.role === "assistant") return parts.get(last)!
    const content: Part[] = []
    const message: ThreadMessageLike = { id, role: "assistant", content }
    parts.set(message, content)
    thread.push(message)
    return content
  }
  for (const message of messages) {
    if (message.role === "user") {
      thread.push(
        message.file
          ? {
              id: message.id,
              role: "user",
              // Words sent with a document show under it. Sent alone, the document is the whole message.
              content:
                message.text === `Uploaded ${message.file.name}`
                  ? []
                  : [{ type: "text", text: message.text }],
              // A document the user sent shows as the attachment it was, not as a line of text about it.
              attachments: [
                {
                  id: message.id,
                  type: "document",
                  name: message.file.name,
                  contentType: message.file.type,
                  status: { type: "complete" },
                  content: [],
                },
              ],
            }
          : { id: message.id, role: "user", content: [{ type: "text", text: message.text }] },
      )
      continue
    }
    const content = reply(message.id)
    if (message.reasoning) content.push({ type: "reasoning", text: message.reasoning })
    if (message.tool)
      content.push({
        type: "tool-call",
        toolCallId: message.id,
        toolName: message.tool.name,
        args: (message.tool.input ?? {}) as never,
        result: message.tool.output,
        isError: message.tool.failed ?? false,
      })
    if (message.result) {
      content.push({
        type: "tool-call",
        toolCallId: message.id,
        toolName: message.result.kind,
        args: {},
        result: message.result,
      })
      const file = writtenFile(message.result, origin)
      if (file) content.push(file)
    }
    if (message.text) content.push({ type: "text", text: message.text })
  }
  if (working) {
    const content = reply("working")
    if (working.reasoning) content.push({ type: "reasoning", text: working.reasoning })
    // Before the model has written or called anything there is still something to show: that it is thinking.
    const step = working.step ?? (working.text || working.reasoning ? null : "thinking")
    // What the model wrote comes first: it says what it is about to do, then does it.
    if (working.text) content.push({ type: "text", text: working.text })
    if (step)
      content.push({ type: "tool-call", toolCallId: `step-${step}`, toolName: step, args: {} })
  }
  return thread
}

const idle: Working = { text: "", reasoning: "", step: null }
const blank = { result: null, tool: null, reasoning: null, file: null }

export function Conversation({
  messages,
  running,
  connected,
  origin,
}: {
  messages: Stored[]
  running: string | null
  /** Whether a model is connected. Until one is, the only thing to do is connect one. */
  connected: boolean
  /** Where this app is being served from, for links to the PDFs it writes. */
  origin: string
}) {
  const router = useRouter()
  // What the user just sent, shown at once while the server stores it.
  const [sending, setSending] = useState<Shown | null>(null)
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
      else if (event.type === "reasoning") setProgress((now) => ({ ...now, reasoning: event.text }))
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

  const begin = async (shown: Shown | null, start: () => Promise<Sent>) => {
    setFailure(undefined)
    setSending(shown ?? { id: "retrying", role: "agent", text: "", ...blank })
    try {
      const sent = await start()
      setStarted(sent)
      setFailure(sent.error)
      router.refresh()
    } catch {
      // The server could not take it at all. Without this the message would vanish and nothing would say why.
      setFailure("That could not be sent. Try again.")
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

  const shown: Shown[] = sending?.role === "user" ? [...messages, sending] : messages

  const runtime = useExternalStoreRuntime({
    messages: toThread(shown, busy ? progress : null, origin),
    isRunning: busy,
    convertMessage: (message: ThreadMessageLike) => message,
    // Ways in for an empty conversation. Once anything has been said they would sit on top of it.
    suggestions: connected && shown.length === 0 && !busy ? suggestions : [],
    adapters: { attachments },
    onNew: async (message: AppendMessage) => {
      const text = message.content
        .flatMap((part) => (part.type === "text" ? [part.text] : []))
        .join("\n")
        .trim()
      // A document and the words typed with it are one message.
      const file = (message.attachments ?? [])
        .map((attachment) => files.current.get(attachment.id))
        .find(Boolean)
      files.current.clear()
      if (file) {
        const data = new FormData()
        data.set("file", file)
        data.set("text", text)
        return begin(
          {
            id: "sending",
            role: "user",
            text: text || `Uploaded ${file.name}`,
            ...blank,
            file: { name: file.name, type: file.type },
          },
          () => uploadDocument({}, data),
        )
      }
      if (!text) return
      const data = new FormData()
      data.set("text", text)
      data.set("timeZone", Intl.DateTimeFormat().resolvedOptions().timeZone)
      // A key pasted to connect a model is shown shortened from the first moment, as it will be stored.
      return begin({ id: "sending", role: "user", text: hideKeys(text), ...blank }, () =>
        sendMessage({}, data),
      )
    },
    onCancel: async () => {
      if (task) await stopWork(task)
    },
    onReload: async () => begin(null, () => retryReply()),
    onEdit: async (message: AppendMessage) => {
      const text = message.content
        .flatMap((part) => (part.type === "text" ? [part.text] : []))
        .join("\n")
        .trim()
      if (!text || !message.sourceId) return
      const data = new FormData()
      data.set("text", text)
      return begin(null, () => editMessage(message.sourceId!, {}, data))
    },
  })

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <div className="flex min-h-0 flex-1 flex-col">
        <Thread components={components} />
        {failure && !busy && (
          <Alert className="mx-auto mb-4 w-[calc(100%-2rem)] max-w-190 rounded-card border-transparent bg-open-wash text-open-ink">
            <AlertDescription className="text-open-ink">{failure}</AlertDescription>
            <AlertAction>
              <Button size="xs" variant="secondary" onClick={() => begin(null, () => retryReply())}>
                Try again
              </Button>
            </AlertAction>
          </Alert>
        )}
      </div>
    </AssistantRuntimeProvider>
  )
}
