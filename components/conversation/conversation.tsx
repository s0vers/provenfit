"use client"

import { useRouter } from "next/navigation"
import { useActionState, useEffect, useOptimistic, useRef, useState } from "react"

import { sendMessage, stopWork, uploadDocument, type Sent } from "@/app/actions"
import { AttachIcon, CheckIcon, SendIcon, StopIcon } from "@/components/icons"
import { ResultCard } from "@/components/results"
import type { Message } from "@/lib/threads"
import type { TaskEvent } from "@/lib/worker/tasks"

type Shown = Pick<Message, "id" | "role" | "text" | "result">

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

function AgentMark() {
  return (
    <span className="-mt-0.5 grid size-7 flex-none place-items-center rounded-full bg-proof text-white">
      <CheckIcon className="size-4" />
    </span>
  )
}

/** The agent speaks in plain text beside its mark; only the user's words are in a bubble. */
function MessageRow({ message }: { message: Shown }) {
  if (message.role === "user")
    return (
      <div className="flex justify-end">
        <p className="max-w-140 rounded-[20px_20px_6px_20px] bg-proof px-4.5 py-2.5 text-[15px] whitespace-pre-wrap text-white">
          {message.text}
        </p>
      </div>
    )
  return (
    <div className="flex gap-3.5">
      <AgentMark />
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        {message.result && <ResultCard result={message.result} />}
        {message.text && <p className="text-[15px] whitespace-pre-wrap">{message.text}</p>}
      </div>
    </div>
  )
}

/** The reply as it is being written, and under it what the agent is doing when it is not writing. */
function Working({ text, step }: { text: string; step: string | null }) {
  return (
    <div className="flex gap-3.5">
      <AgentMark />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        {text && <p className="text-[15px] whitespace-pre-wrap">{text}</p>}
        {(step || !text) && (
          <p role="status" className="flex items-center gap-2.5 py-0.5 text-[13px] text-muted">
            <span className="flex items-center gap-1.5" aria-hidden="true">
              {[0, 160, 320].map((delay) => (
                <span
                  key={delay}
                  className="size-1.5 rounded-full bg-muted motion-safe:animate-pulse"
                  style={{ animationDelay: `${delay}ms` }}
                />
              ))}
            </span>
            {step ? (steps[step] ?? "Working") : <span className="sr-only">Working</span>}
          </p>
        )}
      </div>
    </div>
  )
}

const roundButton =
  "grid size-9 flex-none place-items-center rounded-full outline-none transition-transform duration-150 focus-visible:shadow-focus active:scale-95"

const idle = { text: "", step: null as string | null }

export function Conversation({
  messages,
  running,
}: {
  messages: Message[]
  running: string | null
}) {
  const router = useRouter()
  const [sent, send, sending] = useActionState<Sent, FormData>(sendMessage, {})
  const [uploaded, upload, uploading] = useActionState<Sent, FormData>(uploadDocument, {})
  const [shown, showAtOnce] = useOptimistic(messages, (current: Shown[], text: string) => [
    ...current,
    { id: "sending", role: "user" as const, text, result: null },
  ])
  // Tasks this page has seen end. The actions keep answering with their last task, which must not start again.
  const [ended, setEnded] = useState<string[]>([])
  const [progress, setProgress] = useState(idle)
  const [failure, setFailure] = useState<string>()
  const end = useRef<HTMLDivElement>(null)

  // `running` is the task the server found when the page was opened; the others started from this page.
  const task = [sent.taskId, uploaded.taskId, running].find((id) => id && !ended.includes(id))
  const pending = sending || uploading || Boolean(task)
  const error = failure ?? sent.error ?? uploaded.error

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

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" })
  }, [shown.length, pending, progress])

  return (
    <>
      <div className="flex-1 overflow-y-auto px-6 pt-7">
        <div className="mx-auto flex max-w-190 flex-col gap-5.5 pb-6">
          {shown.map((message) => (
            <MessageRow key={message.id} message={message} />
          ))}
          {pending && <Working {...progress} />}
          {error && !pending && (
            <p role="alert" className="rounded-card bg-open-wash px-4 py-3 text-sm text-open-ink">
              {error}
            </p>
          )}
          <div ref={end} />
        </div>
      </div>

      <div className="mx-auto mb-5.5 flex w-[calc(100%-3rem)] max-w-190 items-end gap-1 rounded-pane py-3 pr-3 pl-3 shadow-field transition-shadow duration-150 focus-within:shadow-focus">
        <form
          action={(form) => {
            const file = form.get("file")
            if (!(file instanceof File) || !file.size) return
            setFailure(undefined)
            showAtOnce(`Uploaded ${file.name}`)
            upload(form)
          }}
        >
          <label
            className={`${roundButton} cursor-pointer text-muted hover:text-ink has-focus-visible:shadow-focus has-disabled:opacity-50`}
          >
            <AttachIcon />
            <input
              type="file"
              name="file"
              accept=".pdf,.txt,.md,application/pdf,text/plain,text/markdown"
              aria-label="Add a document"
              disabled={pending}
              onChange={(event) => event.currentTarget.form?.requestSubmit()}
              className="sr-only"
            />
          </label>
        </form>
        <form
          action={(form) => {
            const text = String(form.get("text") ?? "").trim()
            if (!text) return
            setFailure(undefined)
            showAtOnce(text)
            send(form)
          }}
          className="flex min-w-0 flex-1 items-end gap-2"
        >
          <textarea
            name="text"
            rows={1}
            required
            aria-label="Message"
            placeholder="Message Provenfit"
            disabled={pending}
            onKeyDown={(event) => {
              // Enter sends, as in any chat; Shift+Enter starts a new line.
              if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return
              event.preventDefault()
              event.currentTarget.form?.requestSubmit()
            }}
            className="field-sizing-content max-h-48 min-h-9 flex-1 resize-none bg-transparent px-1 py-1.5 text-[15px] outline-none placeholder:text-muted"
          />
          {task ? (
            <button
              type="button"
              onClick={() => stopWork(task)}
              aria-label="Stop"
              className={`${roundButton} bg-ink text-white`}
            >
              <StopIcon className="size-4.5" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={pending}
              aria-label="Send"
              className={`${roundButton} bg-proof text-white disabled:opacity-50`}
            >
              <SendIcon className="size-4.5" />
            </button>
          )}
        </form>
      </div>
    </>
  )
}
