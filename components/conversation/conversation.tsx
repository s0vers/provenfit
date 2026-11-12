"use client"

import { useActionState, useEffect, useOptimistic, useRef } from "react"

import { sendMessage, uploadDocument } from "@/app/actions"
import { AttachIcon, CheckIcon, SendIcon } from "@/components/icons"
import { ResultCard } from "@/components/results"
import type { Message } from "@/lib/threads"

type Shown = Pick<Message, "id" | "role" | "text" | "result">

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

function Thinking() {
  return (
    <div className="flex gap-3.5" role="status" aria-label="Provenfit is working">
      <AgentMark />
      <span className="flex items-center gap-1.5 py-2">
        {[0, 160, 320].map((delay) => (
          <span
            key={delay}
            className="size-1.5 rounded-full bg-muted motion-safe:animate-pulse"
            style={{ animationDelay: `${delay}ms` }}
          />
        ))}
      </span>
    </div>
  )
}

const roundButton =
  "grid size-9 flex-none place-items-center rounded-full outline-none transition-transform duration-150 focus-visible:shadow-focus active:scale-95"

export function Conversation({ messages }: { messages: Message[] }) {
  const [sent, send, sending] = useActionState(sendMessage, {})
  const [uploaded, upload, uploading] = useActionState(uploadDocument, {})
  const [shown, showAtOnce] = useOptimistic(messages, (current: Shown[], text: string) => [
    ...current,
    { id: "sending", role: "user" as const, text, result: null },
  ])
  const end = useRef<HTMLDivElement>(null)
  const pending = sending || uploading
  const error = sent.error ?? uploaded.error

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" })
  }, [shown.length, pending])

  return (
    <>
      <div className="flex-1 overflow-y-auto px-6 pt-7">
        <div className="mx-auto flex max-w-190 flex-col gap-5.5 pb-6">
          {shown.map((message) => (
            <MessageRow key={message.id} message={message} />
          ))}
          {pending && <Thinking />}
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
          <button
            type="submit"
            disabled={pending}
            aria-label="Send"
            className={`${roundButton} bg-proof text-white disabled:opacity-50`}
          >
            <SendIcon className="size-4.5" />
          </button>
        </form>
      </div>
    </>
  )
}
