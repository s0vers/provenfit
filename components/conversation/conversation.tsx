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
import { useEffect, useMemo, useRef, useState } from "react"

import {
  connectGithubInChat,
  editMessage,
  declineHeld,
  goAhead,
  retryFromHere,
  retryReply,
  sendMessage,
  stopWork,
  uploadDocument,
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
import { hideKeys } from "@/lib/ai/connect"
import { dollars } from "@/lib/ai/prices"
import { pdfPath, type DocumentKind } from "@/lib/applications/document"
import { skillResult, type SkillResult } from "@/lib/skills/results"
import type { Message as Stored } from "@/lib/threads"
import { workingOn } from "@/lib/threads/working-on"
import type { DoneStep, Ended, TaskEvent, TurnSpent } from "@/lib/worker/tasks"

import { HeldActions, HeldCard, NotReadyCard, type HeldStep } from "./held"
import { ChatJob, SendContext } from "./send"
import { isSkill, stepLabels, toolDone } from "./steps"

// Ways in for someone looking at an empty conversation. Each is sent as if typed.
const suggestions = [
  { prompt: "What do you know about me?" },
  { prompt: "Find jobs for me" },
  { prompt: "Review a job I found" },
  { prompt: "What can you do?" },
]

// What a user most often does after each kind of result, offered as one click under the reply. They are
// the user's own next message, so nothing here does anything the conversation could not be asked to do.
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

// The one way in that is a button of its own and not words for the agent: it starts the sign-in at once.
const connectGithub = "Connect GitHub"
// However it is put ("I want to connect GitHub", "log in to github"), a short message asking for it is that
// request and nothing else. Anything longer, or asking to disconnect, is left for the agent to read.
const asksToConnect = (text: string) =>
  text.length <= 80 &&
  !/\bdisconnect|\bdon'?t\b|\bnot\b/i.test(text) &&
  /\b(?:connect|link|log ?in|sign ?in|login|add)\b.*\bgit ?hub\b|\bgit ?hub\b.*\b(?:connect|log ?in|sign ?in|login)\b/i.test(
    text,
  )

/** The follow-ups for the last thing the agent showed in its latest turn, or none. */
function nextSteps(messages: Shown[]) {
  const turn = messages.slice(messages.findLastIndex((message) => message.role === "user") + 1)
  const kind = turn.findLast((message) => message.result)?.result?.kind
  return (kind ? (after[kind] ?? []) : []).map((prompt) => ({ prompt }))
}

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
  if (part.toolName === "not-ready")
    return <NotReadyCard {...(part.args as unknown as Parameters<typeof NotReadyCard>[0])} />
  if (part.toolName === "spent") {
    const { inputTokens, outputTokens, usd, seconds } = part.args as unknown as TurnSpent
    return (
      <p className="mt-2 font-mono text-xs text-muted-foreground tabular-nums">
        {formatTokenCount(inputTokens)} in · {formatTokenCount(outputTokens)} out
        {usd !== null && ` · ${dollars(usd)}`} · {elapsed(seconds)}
      </p>
    )
  }
  // A skill stored without a card to show, which only happens for a turn already over. One that failed shows as
  // a failed step that says why.
  if (isSkill(part.toolName) && !part.isError) return null
  return <ToolRow {...part} />
}

const asText = (value: unknown) =>
  value === undefined ? "" : typeof value === "string" ? value : JSON.stringify(value, null, 2)

/**
 * One tool the agent called, in assistant-ui's tool-call element: what it did in words, what it did it to
 * (the page, the account, the question), and on opening, exactly what was asked and what came back.
 */
const ToolRow: ToolCallMessagePartComponent = (part) => {
  const [open, setOpen] = useState(false)
  const active = stepLabels[part.toolName] ?? `Using ${part.toolName}`
  return (
    <ToolCall
      label={toolDone[part.toolName] ?? `Used ${part.toolName}`}
      activeLabel={active}
      query={workingOn(part.args) ?? ""}
      request={asText(part.args)}
      result={asText(part.result)}
      running={part.result === undefined}
      failed={part.isError}
      open={open}
      onOpenChange={setOpen}
    />
  )
}

const elapsed = (seconds: number) =>
  seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`

/**
 * Counts the seconds since `since`, for the step in progress, or since it was first drawn, for the run as a
 * whole. A page opened while a step is running starts from how long the step has already taken.
 */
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

/** The step in progress: assistant-ui's thinking indicator, with what the step is working on under it. */
function Current({ label, detail, since }: { label: string; detail?: string; since?: number }) {
  const seconds = useSeconds(since)
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <ThinkingIndicator label={label} elapsed={seconds >= 3 ? elapsed(seconds) : undefined} />
      {detail && <p className="truncate text-[13px] text-muted-foreground">{detail}</p>}
    </div>
  )
}

/**
 * Everything the agent has done in the turn it is working on, and what it is doing now, in assistant-ui's
 * run-activity element. One reply can be a lookup, a search, a ranking and a review, each a wait of its own,
 * and a single "Thinking" line that turns into an answer hides all of it. The list is open while the agent
 * works, so each step and the page or file it is reading can be seen as it happens.
 */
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
      // Keyed by the step, so its timer starts again when the step changes.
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

// A message a button sent names its job by id, so the agent knows exactly which is meant. The id is for the
// agent; the user is shown the words.
const plain = (text: string) => text.replace(/ \(job [0-9a-f-]{36}(?:, search "[^"]*")?\)/g, "")

type Shown = Pick<
  Stored,
  "id" | "role" | "text" | "result" | "tool" | "reasoning" | "file" | "createdAt"
>
type Part = Exclude<ThreadMessageLike["content"], string>[number]

const written: Partial<Record<SkillResult["kind"], { kind: DocumentKind; name: string }>> = {
  build_resume: { kind: "resume", name: "Resume" },
  build_cv: { kind: "cv", name: "CV" },
  write_cover_letter: { kind: "cover_letter", name: "Cover letter" },
}

/** A document a writing skill produced, as a file the user can open or download from the reply. */
function writtenFile(result: SkillResult, origin: string): Part | null {
  const document = written[result.kind]
  if (!document || !("jobId" in result)) return null
  return {
    type: "file",
    mimeType: "application/pdf",
    filename: `${document.name} for ${result.company}.pdf`,
    data: new URL(pdfPath(result.jobId, document.kind), origin).href,
  }
}

type Working = {
  text: string
  reasoning: string
  step: string | null
  /** What the step in progress is working on, such as the page being read. */
  detail?: string
  /** The steps already finished in this turn, oldest first. */
  done: DoneStep[]
  /** When the step in progress began, by the server's clock. 0 before the task has said anything. */
  since: number
  /** When the task began, by the same clock. */
  started: number
}

/**
 * Our stored messages as assistant-ui reads them. Everything the agent did in one turn (the tools it called,
 * its reasoning, a skill's card, the sentence after it) is stored as separate messages and shown as one reply,
 * so the agent speaks once per turn.
 */
function toThread(
  messages: Shown[],
  working: Working | null,
  origin: string,
  spent: TurnSpent[],
): ThreadMessageLike[] {
  const thread: ThreadMessageLike[] = []
  // What a turn used goes under the last thing the agent stored while its task ran. Times are compared as
  // text: both are ISO strings from the same database clock. The end is given a second of slack, since the
  // last message is stored just before the task is marked finished.
  const used = new Map<string, TurnSpent>()
  for (const turn of spent) {
    const until = new Date(new Date(turn.to).getTime() + 1000).toISOString()
    const last = messages.findLast(
      (message) =>
        message.role === "agent" && message.createdAt >= turn.from && message.createdAt <= until,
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
  // Paid steps wait for the user only while nothing has been said after them.
  const lastAsked = messages.findLastIndex((message) => message.role === "user")
  for (const [index, message] of messages.entries()) {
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
                  : [{ type: "text", text: plain(message.text) }],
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
          : {
              id: message.id,
              role: "user",
              content: [{ type: "text", text: plain(message.text) }],
            },
      )
      continue
    }
    const content = reply(message.id)
    if (message.reasoning) content.push({ type: "reasoning", text: message.reasoning })
    // Paid steps held in the same round are one card, with one Go.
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
    }
    // A step that could not run yet offers what it needs, while nothing has been said after it.
    else if (message.tool?.needs && !message.result)
      content.push({
        type: "tool-call",
        toolCallId: message.id,
        toolName: "not-ready",
        args: {
          name: message.tool.name,
          reason: String(message.tool.output ?? ""),
          needs: message.tool.needs,
          message: message.id,
          live: index > lastAsked,
        } as never,
        result: null,
      })
    // A card keeps its skill's input under `tool` too, and is drawn as its card.
    else if (message.tool && !message.result)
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
    // What the model wrote comes first: it says what it is about to do, then does it.
    if (working.text) content.push({ type: "text", text: working.text })
    // Then everything done so far and what is happening now. Between steps the model is deciding what to do
    // next or writing its answer, and that is said too.
    content.push({
      type: "tool-call",
      toolCallId: "working",
      toolName: "working",
      args: {
        done: working.done,
        now: working.step ?? (working.text ? "writing" : "thinking"),
        ...(working.step && working.detail && { detail: working.detail }),
        // The server's times, so a page opened in the middle of a turn counts from where the turn is. Until
        // the task has said anything there are none, and the timers count from when the line was drawn.
        ...(working.since && { since: working.since }),
        ...(working.started && { started: working.started }),
      },
    })
  }
  return thread
}

/** What shows under a turn that did not finish: why it failed, or that the user stopped it. */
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
  running,
  unfinished,
  spent,
  github,
  connected,
  origin,
}: {
  /** The chat shown, or null for a new chat that nothing has been said in yet. */
  chat: string | null
  /** The job a job's chat is about, else null. */
  jobId: string | null
  /** What a new chat opens with. It is shown, never stored, and is gone once the first message is sent. */
  greeting: string | null
  messages: Stored[]
  running: string | null
  /** How the last task ended, when it failed or was stopped and nothing has been said since. */
  unfinished: Ended | null
  /** What each finished turn used, shown under its reply. */
  spent: TurnSpent[]
  /** Whether GitHub is connected. Until it is, the conversation offers a button that connects it. */
  github: boolean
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
  const [failure, setFailure] = useState<Notice | undefined>(
    unfinished ? noticeOf(unfinished) : undefined,
  )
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
      else if (event.type === "step")
        // The server keeps the list of what was done and when the step began, so a page opened in the middle
        // of a turn shows the same steps and times as one that watched it all.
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
        // Closed here, or the browser would connect again and be told the same ending.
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
      // The first message made the chat, which now has an address of its own. Its page picks up the task
      // there, so this one keeps showing what was sent until it is replaced.
      if (sent.chat && sent.chat !== chat) {
        leaving = true
        router.replace(`/chat/${sent.chat}`)
        return
      }
      setStarted(sent)
      setFailure(sent.error ? { text: sent.error } : undefined)
      router.refresh()
    } catch {
      // The server could not take it at all. Without this the message would vanish and nothing would say why.
      setFailure({ text: "That could not be sent. Try again." })
    } finally {
      if (!leaving) setSending(null)
    }
  }

  /** Sends words as the user's next message. The composer and the buttons on cards both come through here. */
  const say = (text: string) => {
    // Asking to connect GitHub, by the button or in the same words, starts the sign-in with no model asked.
    if (asksToConnect(text))
      return begin({ id: "sending", role: "user", text: connectGithub, ...blank }, (id) =>
        connectGithubInChat(id),
      )
    const data = new FormData()
    data.set("text", text)
    data.set("timeZone", Intl.DateTimeFormat().resolvedOptions().timeZone)
    // A key pasted to connect a model is shown shortened from the first moment, as it will be stored.
    return begin({ id: "sending", role: "user", text: hideKeys(text), ...blank }, (id) =>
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

  // A new chat opens on its greeting, which is shown as the agent's first words and was never stored.
  const said: Shown[] =
    !messages.length && greeting
      ? [{ id: "greeting", role: "agent", text: greeting, ...blank }]
      : messages
  const shown: Shown[] = sending?.role === "user" ? [...said, sending] : said

  const runtime = useExternalStoreRuntime({
    messages: toThread(shown, busy ? progress : null, origin, spent),
    isRunning: busy,
    convertMessage: (message: ThreadMessageLike) => message,
    // Ways in for an empty conversation. Once anything has been said they would sit on top of it.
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
          (id) => uploadDocument(id, data),
        )
      }
      if (!text) return
      return say(text)
    },
    onCancel: async () => {
      if (task) await stopWork(task)
    },
    // Taking an answer again acts on a stored message, so a new chat offers neither, not even under its greeting.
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
      <ChatJob value={{ jobId }}>
        <SendContext
          value={
            busy
              ? null
              : {
                  say,
                  run: (text, start) =>
                    begin({ id: "sending", role: "user", text, ...blank }, start),
                }
          }
        >
          <div className="flex min-h-0 flex-1 flex-col">
            {/* The thread fills its parent, so it has one of its own and the failure under it stays in the pane. */}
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
              // The words and the buttons share one row that wraps: beside each other when there is room,
              // the buttons under the words when there is not, so the buttons never cover what went wrong.
              <Alert className="mx-auto mb-4 flex w-[calc(100%-2rem)] max-w-190 flex-none flex-wrap items-center gap-x-3 gap-y-2 rounded-card border-transparent bg-open-wash text-open-ink has-data-[slot=alert-action]:pr-2.5">
                <AlertDescription className="min-w-0 flex-[1_1_15rem] text-open-ink">
                  {failure.text}
                </AlertDescription>
                {/* In a new chat nothing was stored to answer again, as when a document could not be read. */}
                {/* From here keeps what the turn already did; Try again takes the whole turn again. */}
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
