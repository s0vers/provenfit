"use client"

import { CheckIcon, CopyIcon, PaperclipIcon, ArrowUpIcon, SquareIcon } from "lucide-react"
import { useRouter } from "next/navigation"
import {
  useActionState,
  useEffect,
  useOptimistic,
  useRef,
  useState,
  useTransition,
  type ReactNode,
} from "react"

import { retryReply, sendMessage, stopWork, uploadDocument, type Sent } from "@/app/actions"
import { CheckIcon as ProofMark } from "@/components/icons"
import { ResultCard } from "@/components/results"
import { Alert, AlertAction, AlertDescription } from "@/components/ui/alert"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Button } from "@/components/ui/button"
import { Marker, MarkerContent } from "@/components/ui/marker"
import { Message, MessageContent } from "@/components/ui/message"
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import type { Message as Stored } from "@/lib/threads"
import type { TaskEvent } from "@/lib/worker/tasks"

import { Markdown } from "./markdown"

type Shown = Pick<Stored, "id" | "role" | "text" | "result">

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
const starters = [
  "What do you know about me?",
  "Find jobs for me",
  "Review a job I found",
  "What can you do?",
]

/** The round check beside everything the agent says. It is the agent's mark, not the logo. */
function AgentMark() {
  return (
    <span
      aria-hidden="true"
      className="mt-px grid size-7 flex-none place-items-center rounded-full bg-primary text-primary-foreground"
    >
      <ProofMark className="size-4" />
    </span>
  )
}

function AgentRow({ children }: { children: ReactNode }) {
  return (
    <Message className="gap-3.5">
      <AgentMark />
      <MessageContent className="gap-3">{children}</MessageContent>
    </Message>
  )
}

function Copy({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={copied ? "Copied" : "Copy"}
            className="-ml-2 text-muted-foreground opacity-0 transition-opacity duration-150 group-focus-within/message:opacity-100 group-hover/message:opacity-100 pointer-coarse:opacity-100"
            onClick={async () => {
              await navigator.clipboard.writeText(text)
              setCopied(true)
              setTimeout(() => setCopied(false), 1500)
            }}
          />
        }
      >
        {copied ? <CheckIcon /> : <CopyIcon />}
      </TooltipTrigger>
      <TooltipContent side="bottom">{copied ? "Copied" : "Copy"}</TooltipContent>
    </Tooltip>
  )
}

/** The agent speaks in plain text beside its mark; only the user's words are in a bubble. */
function MessageRow({ message }: { message: Shown }) {
  if (message.role === "user")
    return (
      <Message align="end">
        <Bubble align="end" className="max-w-140">
          <BubbleContent className="rounded-br-md whitespace-pre-wrap">
            {message.text}
          </BubbleContent>
        </Bubble>
      </Message>
    )
  return (
    <AgentRow>
      {message.result && <ResultCard result={message.result} />}
      {message.text && (
        <div className="flex flex-col gap-1">
          <Markdown>{message.text}</Markdown>
          <Copy text={message.text} />
        </div>
      )}
    </AgentRow>
  )
}

/** The reply as it is being written, and under it what the agent is doing when it is not writing. */
function Working({ text, step }: { text: string; step: string | null }) {
  return (
    <AgentRow>
      {text && <Markdown>{text}</Markdown>}
      {(step || !text) && (
        <p
          role="status"
          className="flex h-7 items-center gap-2.5 text-[13px] text-muted-foreground"
        >
          <span className="flex items-center gap-1" aria-hidden="true">
            {[0, 160, 320].map((delay) => (
              <span
                key={delay}
                className="size-1.5 rounded-full bg-muted-foreground/70 motion-safe:animate-pulse"
                style={{ animationDelay: `${delay}ms` }}
              />
            ))}
          </span>
          {step ? (steps[step] ?? "Working") : <span className="sr-only">Working</span>}
        </p>
      )}
    </AgentRow>
  )
}

function Welcome({ onPick, disabled }: { onPick: (text: string) => void; disabled: boolean }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-6 pb-10 text-center">
      <div className="flex flex-col gap-1.5">
        <h2 className="text-xl font-semibold tracking-tight">What are you looking for?</h2>
        <p className="mx-auto max-w-sm text-[15px] text-muted-foreground">
          Add your resume with the paperclip, or start with one of these.
        </p>
      </div>
      <div className="flex max-w-lg flex-wrap justify-center gap-2">
        {starters.map((text) => (
          <Button key={text} variant="secondary" disabled={disabled} onClick={() => onPick(text)}>
            {text}
          </Button>
        ))}
      </div>
    </div>
  )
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
  const [sent, send, sending] = useActionState<Sent, FormData>(sendMessage, {})
  const [uploaded, upload, uploading] = useActionState<Sent, FormData>(uploadDocument, {})
  const [retried, retry, retrying] = useActionState<Sent, FormData>(retryReply, {})
  const [, startTransition] = useTransition()
  const [shown, showAtOnce] = useOptimistic(messages, (current: Shown[], text: string) => [
    ...current,
    { id: "sending", role: "user" as const, text, result: null },
  ])
  // Tasks this page has seen end. The actions keep answering with their last task, which must not start again.
  const [ended, setEnded] = useState<string[]>([])
  const [progress, setProgress] = useState(idle)
  const [outcome, setOutcome] = useState<{ error?: string; stopped?: boolean }>({})
  const field = useRef<HTMLTextAreaElement>(null)
  const form = useRef<HTMLFormElement>(null)

  // `running` is the task the server found when the page was opened; the others started from this page.
  const task = [sent.taskId, uploaded.taskId, retried.taskId, running].find(
    (id) => id && !ended.includes(id),
  )
  const pending = sending || uploading || retrying || Boolean(task)
  const error = outcome.error ?? sent.error ?? uploaded.error ?? retried.error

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
        setOutcome({ error: event.error, stopped: event.state === "cancelled" })
        setEnded((before) => [...before, task])
        setProgress(idle)
        router.refresh()
        // Back to the field, so the next message can be typed without reaching for the mouse.
        requestAnimationFrame(() => field.current?.focus())
      }
    }
    return () => events.close()
  }, [task, router])

  const say = (text: string) => {
    const data = new FormData()
    data.set("text", text)
    setOutcome({})
    startTransition(() => {
      showAtOnce(text)
      send(data)
    })
  }

  return (
    <>
      <MessageScrollerProvider autoScroll>
        <MessageScroller className="flex-1">
          <MessageScrollerViewport>
            <MessageScrollerContent className="mx-auto w-full max-w-190 gap-5.5 px-6 pt-7 pb-6">
              {shown.length === 0 && !pending && <Welcome onPick={say} disabled={pending} />}
              {shown.map((message) => (
                <MessageScrollerItem
                  key={message.id}
                  messageId={message.id}
                  scrollAnchor={message.role === "user"}
                >
                  <MessageRow message={message} />
                </MessageScrollerItem>
              ))}
              {pending && (
                <MessageScrollerItem messageId="working">
                  <Working {...progress} />
                </MessageScrollerItem>
              )}
              {outcome.stopped && !pending && (
                <MessageScrollerItem messageId="stopped">
                  <Marker variant="separator">
                    <MarkerContent>Stopped</MarkerContent>
                  </Marker>
                </MessageScrollerItem>
              )}
              {error && !pending && (
                <MessageScrollerItem messageId="error">
                  <Alert className="rounded-card border-transparent bg-open-wash text-open-ink">
                    <AlertDescription className="text-open-ink">{error}</AlertDescription>
                    <AlertAction>
                      <form
                        action={(data) => {
                          setOutcome({})
                          retry(data)
                        }}
                      >
                        <Button type="submit" size="xs" variant="secondary">
                          Try again
                        </Button>
                      </form>
                    </AlertAction>
                  </Alert>
                </MessageScrollerItem>
              )}
            </MessageScrollerContent>
          </MessageScrollerViewport>
          <MessageScrollerButton />
        </MessageScroller>
      </MessageScrollerProvider>

      <div className="mx-auto mb-5.5 flex w-[calc(100%-3rem)] max-w-190 items-end gap-1 rounded-[26px] bg-card p-2 shadow-card ring-1 ring-input transition-shadow duration-150 focus-within:ring-foreground/40">
        <form
          action={(data) => {
            const file = data.get("file")
            if (!(file instanceof File) || !file.size) return
            setOutcome({})
            showAtOnce(`Uploaded ${file.name}`)
            upload(data)
          }}
        >
          <Tooltip>
            <TooltipTrigger
              render={
                <label className="grid size-9 flex-none cursor-pointer place-items-center rounded-full text-muted-foreground transition-colors duration-150 hover:bg-muted hover:text-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring has-disabled:pointer-events-none has-disabled:opacity-50" />
              }
            >
              <PaperclipIcon className="size-4.5" />
              <input
                type="file"
                name="file"
                accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown"
                aria-label="Add a document"
                disabled={pending}
                onChange={(event) => event.currentTarget.form?.requestSubmit()}
                className="sr-only"
              />
            </TooltipTrigger>
            <TooltipContent>Add a resume or document</TooltipContent>
          </Tooltip>
        </form>
        <form
          ref={form}
          action={(data) => {
            const text = String(data.get("text") ?? "").trim()
            if (!text) return
            setOutcome({})
            showAtOnce(text)
            send(data)
          }}
          className="flex min-w-0 flex-1 items-end gap-2"
        >
          <textarea
            ref={field}
            name="text"
            rows={1}
            required
            autoFocus
            aria-label="Message"
            placeholder="Message Provenfit"
            disabled={pending}
            onKeyDown={(event) => {
              // Enter sends, as in any chat; Shift+Enter starts a new line.
              if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return
              event.preventDefault()
              form.current?.requestSubmit()
            }}
            className="field-sizing-content max-h-48 min-h-9 flex-1 resize-none bg-transparent px-1 py-1.5 text-[15px] outline-none placeholder:text-muted-foreground disabled:opacity-60"
          />
          {task ? (
            <Button
              type="button"
              size="icon"
              variant="secondary"
              aria-label="Stop"
              onClick={() => stopWork(task)}
            >
              <SquareIcon className="fill-current" />
            </Button>
          ) : (
            <Button type="submit" size="icon" aria-label="Send" disabled={pending}>
              <ArrowUpIcon />
            </Button>
          )}
        </form>
      </div>
    </>
  )
}
