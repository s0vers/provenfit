"use client"

import {
  AssistantRuntimeProvider,
  useExternalStoreRuntime,
  type AppendMessage,
  type AttachmentAdapter,
  type ThreadMessageLike,
  type ToolCallMessagePartComponent,
} from "@assistant-ui/react"
import { CheckIcon } from "lucide-react"
import { useRouter } from "next/navigation"
import { useContext, useEffect, useMemo, useRef, useState } from "react"

import {
  connectGithubInChat,
  editMessage,
  declineHeld,
  doWithJob,
  earlierMessages,
  goAhead,
  retryFromHere,
  retryReply,
  sayInJobChat,
  sendMessage,
  stopWork,
  toolOutputOf,
  uploadDocument,
  type JobAction,
  type Sent,
} from "@/app/actions"
import { RunActivity, type RunActivityEntry } from "@/components/assistant-ui/elements/run-activity"
import { ThinkingIndicator } from "@/components/assistant-ui/elements/thinking-indicator"
import { Thread } from "@/components/assistant-ui/elements/thread.aui"
import { ToolCall } from "@/components/assistant-ui/elements/tool-call"
import { formatTokenCount } from "@/components/assistant-ui/utils/tokens"
import { ResultCard } from "@/components/results"
import { Alert, AlertAction, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { hideKnownKeys } from "@/lib/ai/connect"
import { dollars } from "@/lib/ai/prices"
import { documentFileName, pdfPath, type DocumentKind } from "@/lib/applications/document"
import { skillResult, type SkillResult } from "@/lib/skills/results"
import type { Cursor, Message as Stored } from "@/lib/threads"
import { workingOn } from "@/lib/threads/working-on"
import type { DoneStep, Ended, TaskEvent, TurnSpent } from "@/lib/worker/tasks"

import { HeldActions, HeldCard, type HeldStep } from "./held"
import { ChatJob, SendContext } from "./send"
import { isSkill, stepLabels, toolDone } from "./steps"

const suggestions = [
  { prompt: "What do you know about me?" },
  { prompt: "Find jobs for me" },
  { prompt: "Review a job I found" },
  { prompt: "What can you do?" },
]

const after: Partial<Record<SkillResult["kind"], string[]>> = {
  import_document: ["Find jobs that fit me", "What do you know about me now?"],
  import_github: ["Find jobs that fit me"],
  find_jobs: ["Show me the best matches"],
  pick_jobs: ["Review the best match", "Review the top three"],
  review_job: ["Write a resume for it", "Write a cover letter for it", "It is not a fit"],
  read_posting: ["Review it against my background"],
  build_resume: ["Run the ATS check on it", "Write a cover letter too", "I applied"],
  build_cv: ["Write a cover letter too", "I applied"],
  write_cover_letter: ["I applied", "Prepare me for the interview"],
  ats_check: ["Rewrite the resume to cover what is absent", "I applied"],
  interview_prep: ["Ask me the first question"],
}

const connectGithub = "Connect GitHub"
const asksToConnect = (text: string) =>
  text.length <= 80 &&
  !/\bdisconnect|\bdon'?t\b|\bnot\b/i.test(text) &&
  /\b(?:connect|link|log ?in|sign ?in|login|add)\b.*\bgit ?hub\b|\bgit ?hub\b.*\b(?:connect|log ?in|sign ?in|login)\b/i.test(
    text,
  )

const onAJob: Record<string, JobAction | null> = {
  "Write a resume for it": "resume",
  "Write a cover letter for it": "cover_letter",
  "Write a cover letter too": "cover_letter",
  "Run the ATS check on it": "ats",
  "Prepare me for the interview": "prep",
  "Rewrite the resume to cover what is absent": null,
}

const cardJob = (messages: Shown[]) => {
  const turn = messages.slice(messages.findLastIndex((message) => message.role === "user") + 1)
  const card = turn.findLast((message) => message.result)?.result
  return card && "jobId" in card ? card.jobId : null
}

function nextSteps(messages: Shown[]) {
  const turn = messages.slice(messages.findLastIndex((message) => message.role === "user") + 1)
  const kind = turn.findLast((message) => message.result)?.result?.kind
  return (kind ? (after[kind] ?? []) : []).map((prompt) => ({ prompt }))
}

const ToolPart: ToolCallMessagePartComponent = (part) => {
  const finished = skillResult.safeParse(part.result)
  if (finished.success)
    return (
      <div className="my-2.5">
        <ResultCard result={finished.data} />
      </div>
    )
  if (part.toolName === "working") {
    const { done, now, detail, since, started } = part.args as {
      done: DoneStep[]
      now: string
      detail?: string
      since?: number
      started?: number
    }
    return <Activity done={done} now={now} detail={detail} since={since} started={started} />
  }
  if (part.toolName === "held") {
    const { steps, live } = part.args as unknown as { steps: HeldStep[]; live: boolean }
    return <HeldCard steps={steps} live={live} />
  }
  if (part.toolName === "spent") {
    const { inputTokens, outputTokens, usd, seconds } = part.args as unknown as TurnSpent
    return (
      <p className="mt-2 font-mono text-xs text-muted-foreground tabular-nums">
        {formatTokenCount(inputTokens)} in · {formatTokenCount(outputTokens)} out
        {usd !== null && ` · ${dollars(usd)}`} · {elapsed(seconds)}
      </p>
    )
  }
  if (isSkill(part.toolName) && !part.isError) return null
  return <ToolRow {...part} />
}

const outputLater = { outputLater: true }
const isLater = (value: unknown) =>
  typeof value === "object" && value !== null && "outputLater" in value

const asText = (value: unknown) =>
  value === undefined ? "" : typeof value === "string" ? value : JSON.stringify(value, null, 2)

const ToolRow: ToolCallMessagePartComponent = (part) => {
  const [open, setOpen] = useState(false)
  const [read, setRead] = useState<{ output: unknown } | null>(null)
  const chat = useContext(ChatJob)?.chat ?? null
  const later = isLater(part.result)
  const active = stepLabels[part.toolName] ?? `Using ${part.toolName}`
  const result = !later ? part.result : read ? read.output : undefined
  const openChange = (opened: boolean) => {
    setOpen(opened)
    if (opened && later && !read && chat)
      void toolOutputOf(chat, part.toolCallId).then((output) => setRead({ output }))
  }
  return (
    <ToolCall
      label={toolDone[part.toolName] ?? `Used ${part.toolName}`}
      activeLabel={active}
      query={workingOn(part.args) ?? ""}
      request={asText(part.args)}
      result={later && !read ? "Loading…" : asText(result)}
      running={part.result === undefined}
      failed={part.isError}
      open={open}
      onOpenChange={openChange}
    />
  )
}

const elapsed = (seconds: number) =>
  seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`

function useSeconds(since?: number) {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    const began = since ?? Date.now()
    const count = () => setSeconds(Math.max(0, Math.round((Date.now() - began) / 1000)))
    const first = setTimeout(count, 0)
    const tick = setInterval(count, 1000)
    return () => {
      clearTimeout(first)
      clearInterval(tick)
    }
  }, [since])
  return seconds
}

function Current({ label, detail, since }: { label: string; detail?: string; since?: number }) {
  const seconds = useSeconds(since)
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <ThinkingIndicator label={label} elapsed={seconds >= 3 ? elapsed(seconds) : undefined} />
      {detail && <p className="truncate text-[13px] text-muted-foreground">{detail}</p>}
    </div>
  )
}

function Activity({
  done,
  now,
  detail,
  since,
  started,
}: {
  done: DoneStep[]
  now: string
  detail?: string
  since?: number
  started?: number
}) {
  const [open, setOpen] = useState(true)
  const seconds = useSeconds(started)
  const label = stepLabels[now] ?? now
  const entries: RunActivityEntry[] = [
    ...done.map((step, index) => ({
      id: `done-${index}`,
      kind: "tool" as const,
      label: stepLabels[step.name] ?? step.name,
      content: (
        <div className="flex min-w-0 items-baseline gap-2 text-[13px] text-muted-foreground">
          <CheckIcon aria-hidden="true" className="size-3.5 flex-none translate-y-0.5" />
          <span className="flex-none">{stepLabels[step.name] ?? step.name}</span>
          {step.detail && <span className="min-w-0 truncate opacity-80">{step.detail}</span>}
          {step.seconds >= 1 && (
            <span className="ml-auto flex-none text-xs tabular-nums opacity-70">
              {elapsed(step.seconds)}
            </span>
          )}
        </div>
      ),
    })),
    {
      id: "now",
      kind: "tool",
      label,
      content: (
        <Current key={`${done.length}-${now}`} label={label} detail={detail} since={since} />
      ),
    },
  ]
  return (
    <RunActivity
      status="running"
      statusLabel={done.length ? `Working, step ${done.length + 1}` : "Working"}
      durationLabel={seconds >= 3 ? elapsed(seconds) : undefined}
      entries={entries}
      open={open}
      onOpenChange={setOpen}
    />
  )
}

const components = { ToolFallback: ToolPart }

const withoutJobIds = (text: string) =>
  text.replace(/ \(job [0-9a-f-]{36}(?:, search "[^"]*")?\)/g, "")

const lastMessageSlackMs = 1000

type Shown = Pick<
  Stored,
  "id" | "role" | "text" | "result" | "tool" | "reasoning" | "file" | "createdAt"
>
type Part = Exclude<ThreadMessageLike["content"], string>[number]

const written: Partial<Record<SkillResult["kind"], DocumentKind>> = {
  build_resume: "resume",
  build_cv: "cv",
  write_cover_letter: "cover_letter",
}

function writtenFile(result: SkillResult, origin: string): Part | null {
  const kind = written[result.kind]
  if (!kind || !("jobId" in result)) return null
  return {
    type: "file",
    mimeType: "application/pdf",
    filename: documentFileName(kind, result.title, result.company),
    data: new URL(pdfPath(result.jobId, kind), origin).href,
  }
}

type Working = {
  text: string
  reasoning: string
  step: string | null
  detail?: string
  done: DoneStep[]
  since: number
  started: number
}

function toThread(
  messages: Shown[],
  working: Working | null,
  origin: string,
  spent: TurnSpent[],
): ThreadMessageLike[] {
  const thread: ThreadMessageLike[] = []
  const used = new Map<string, TurnSpent>()
  for (const turn of spent) {
    const untilWithSlack = new Date(new Date(turn.to).getTime() + lastMessageSlackMs).toISOString()
    const last = messages.findLast(
      (message) =>
        message.role === "agent" &&
        message.createdAt >= turn.from &&
        message.createdAt <= untilWithSlack,
    )
    if (last) used.set(last.id, turn)
  }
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
  const lastAsked = messages.findLastIndex((message) => message.role === "user")
  for (const [index, message] of messages.entries()) {
    if (message.role === "user") {
      thread.push(
        message.file
          ? {
              id: message.id,
              role: "user",
              content:
                message.text === `Uploaded ${message.file.name}`
                  ? []
                  : [{ type: "text", text: withoutJobIds(message.text) }],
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
          : {
              id: message.id,
              role: "user",
              content: [{ type: "text", text: withoutJobIds(message.text) }],
            },
      )
      continue
    }
    const content = reply(message.id)
    if (message.reasoning) content.push({ type: "reasoning", text: message.reasoning })
    if (message.tool?.held && !message.result) {
      const step = { name: message.tool.name, held: message.tool.held }
      const last = content.at(-1)
      if (last?.type === "tool-call" && last.toolName === "held")
        (last.args as unknown as { steps: HeldStep[] }).steps.push(step)
      else
        content.push({
          type: "tool-call",
          toolCallId: message.id,
          toolName: "held",
          args: { steps: [step], live: index > lastAsked } as never,
          result: null,
        })
    } else if (message.tool && !message.result)
      content.push({
        type: "tool-call",
        toolCallId: message.id,
        toolName: message.tool.name,
        args: (message.tool.input ?? {}) as never,
        result: message.tool.outputLater ? outputLater : message.tool.output,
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
    const turn = used.get(message.id)
    if (turn)
      content.push({
        type: "tool-call",
        toolCallId: `spent-${message.id}`,
        toolName: "spent",
        args: turn as never,
        result: turn,
      })
  }
  if (working) {
    const content = reply("working")
    if (working.reasoning) content.push({ type: "reasoning", text: working.reasoning })
    if (working.text) content.push({ type: "text", text: working.text })
    content.push({
      type: "tool-call",
      toolCallId: "working",
      toolName: "working",
      args: {
        done: working.done,
        now: working.step ?? (working.text ? "writing" : "thinking"),
        ...(working.step && working.detail && { detail: working.detail }),
        ...(working.since && { since: working.since }),
        ...(working.started && { started: working.started }),
      },
    })
  }
  return thread
}

type Notice = { text: string; stopped?: boolean }

const noticeOf = (end: Ended | { state: "failed" | "cancelled"; error?: string }): Notice =>
  end.state === "cancelled"
    ? { text: "Stopped.", stopped: true }
    : { text: ("error" in end && end.error) || "That did not finish." }

const idle: Working = { text: "", reasoning: "", step: null, done: [], since: 0, started: 0 }
const blank = { result: null, tool: null, reasoning: null, file: null, createdAt: "" }

export function Conversation({
  chat,
  jobId,
  greeting,
  messages,
  earlier,
  running,
  unfinished,
  spent,
  github,
  connected,
  origin,
}: {
  chat: string | null
  jobId: string | null
  greeting: string | null
  messages: Stored[]
  earlier: Cursor | null
  running: string | null
  unfinished: Ended | null
  spent: TurnSpent[]
  github: boolean
  connected: boolean
  origin: string
}) {
  const router = useRouter()
  const [sending, setSending] = useState<Shown | null>(null)
  const [started, setStarted] = useState<Sent>({})
  const [ended, setEnded] = useState<string[]>([])
  const [progress, setProgress] = useState(idle)
  const [failure, setFailure] = useState<Notice | undefined>(
    unfinished ? noticeOf(unfinished) : undefined,
  )
  const files = useRef(new Map<string, File>())
  const [older, setOlder] = useState<{
    after: string
    messages: Stored[]
    spent: TurnSpent[]
    earlier: Cursor | null
  } | null>(null)
  const loaded = older && earlier && older.after === earlier.id ? older : null
  const history = loaded ? [...loaded.messages, ...messages] : messages
  const allSpent = loaded ? [...loaded.spent, ...spent] : spent
  const before = loaded ? loaded.earlier : earlier

  const task = [started.taskId, running].find((id) => id && !ended.includes(id)) ?? null
  const busy = sending !== null || task !== null

  useEffect(() => {
    if (!task) return
    const events = new EventSource(`/api/tasks/${task}`)
    events.onmessage = (message) => {
      const event = JSON.parse(message.data) as TaskEvent
      if (event.type === "text") setProgress((now) => ({ ...now, text: event.text }))
      else if (event.type === "reasoning") setProgress((now) => ({ ...now, reasoning: event.text }))
      else if (event.type === "step")
        setProgress((now) => ({
          ...now,
          step: event.name,
          detail: event.detail,
          since: event.since,
          started: event.started,
          done: event.done,
        }))
      else if (event.type === "saved") router.refresh()
      else if (event.type === "end") {
        events.close()
        setFailure(
          event.state === "done" ? undefined : noticeOf({ state: event.state, error: event.error }),
        )
        setEnded((before) => [...before, task])
        setProgress(idle)
        router.refresh()
      }
    }
    return () => events.close()
  }, [task, router])

  const begin = async (shown: Shown | null, start: (chat: string | null) => Promise<Sent>) => {
    setFailure(undefined)
    setSending(shown ?? { id: "retrying", role: "agent", text: "", ...blank })
    let leaving = false
    try {
      const sent = await start(chat)
      if (sent.chat && sent.chat !== chat) {
        leaving = true
        router.replace(`/chat/${sent.chat}`)
        return
      }
      setStarted(sent)
      setFailure(sent.error ? { text: sent.error } : undefined)
      router.refresh()
    } catch {
      setFailure({ text: "That could not be sent. Try again." })
    } finally {
      if (!leaving) setSending(null)
    }
  }

  const say = (text: string) => {
    const named = cardJob(shown)
    if (text in onAJob && named && named !== jobId) {
      const action = onAJob[text]
      return begin({ id: "sending", role: "user", text, ...blank }, () =>
        action ? doWithJob(null, action, named) : sayInJobChat(named, text),
      )
    }
    if (asksToConnect(text))
      return begin({ id: "sending", role: "user", text: connectGithub, ...blank }, (id) =>
        connectGithubInChat(id),
      )
    const data = new FormData()
    data.set("text", text)
    data.set("timeZone", Intl.DateTimeFormat().resolvedOptions().timeZone)
    return begin({ id: "sending", role: "user", text: hideKnownKeys(text, []), ...blank }, (id) =>
      sendMessage(id, data),
    )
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

  const said: Shown[] =
    !history.length && greeting
      ? [{ id: "greeting", role: "agent", text: greeting, ...blank }]
      : history
  const shown: Shown[] = sending?.role === "user" ? [...said, sending] : said

  const runtime = useExternalStoreRuntime({
    messages: toThread(shown, busy ? progress : null, origin, allSpent),
    isRunning: busy,
    hasEarlier: before !== null,
    onLoadEarlier: async () => {
      if (!chat || !earlier || !before) return
      const page = await earlierMessages(chat, before)
      if (!page) return
      setOlder({
        after: earlier.id,
        messages: [...page.messages, ...(loaded?.messages ?? [])],
        spent: [...page.spent, ...(loaded?.spent ?? [])],
        earlier: page.earlier,
      })
    },
    convertMessage: (message: ThreadMessageLike) => message,
    suggestions:
      !connected || busy
        ? []
        : [
            ...(shown.length === 0 ? suggestions : nextSteps(shown)),
            ...(github ? [] : [{ prompt: connectGithub }]),
          ],
    adapters: { attachments },
    onNew: async (message: AppendMessage) => {
      const text = message.content
        .flatMap((part) => (part.type === "text" ? [part.text] : []))
        .join("\n")
        .trim()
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
          (id) => uploadDocument(id, data),
        )
      }
      if (!text) return
      return say(text)
    },
    onCancel: async () => {
      if (task) await stopWork(task)
    },
    ...(chat && {
      onReload: async () => begin(null, () => retryReply(chat)),
      onEdit: async (message: AppendMessage) => {
        const text = message.content
          .flatMap((part) => (part.type === "text" ? [part.text] : []))
          .join("\n")
          .trim()
        if (!text || !message.sourceId) return
        const data = new FormData()
        data.set("text", text)
        return begin(null, () => editMessage(chat, message.sourceId!, data))
      },
    }),
  })

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <ChatJob value={{ jobId, chat }}>
        <SendContext
          value={
            busy
              ? null
              : {
                  say,
                  run: (text, start) =>
                    begin({ id: "sending", role: "user", text, ...blank }, start),
                  act: (start) => begin(null, start),
                }
          }
        >
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="min-h-0 flex-1">
              <HeldActions
                value={
                  chat && !busy
                    ? {
                        go: () => begin(null, () => goAhead(chat)),
                        cancel: () => begin(null, () => declineHeld(chat)),
                      }
                    : null
                }
              >
                <Thread components={components} />
              </HeldActions>
            </div>
            {failure && !busy && (
              <Alert className="mx-auto mb-4 flex w-[calc(100%-2rem)] max-w-190 flex-none flex-wrap items-center gap-x-3 gap-y-2 rounded-card border-transparent bg-open-wash text-open-ink has-data-[slot=alert-action]:pr-2.5">
                <AlertDescription className="min-w-0 flex-[1_1_15rem] text-open-ink">
                  {failure.text}
                </AlertDescription>
                {chat && (
                  <AlertAction className="static ml-auto flex flex-none gap-1.5">
                    <Button
                      size="xs"
                      variant="secondary"
                      onClick={() => begin(null, () => retryFromHere(chat))}
                    >
                      {failure.stopped ? "Continue" : "Try again from here"}
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => begin(null, () => retryReply(chat))}
                    >
                      Try again
                    </Button>
                  </AlertAction>
                )}
              </Alert>
            )}
          </div>
        </SendContext>
      </ChatJob>
    </AssistantRuntimeProvider>
  )
}
