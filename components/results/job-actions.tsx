"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useContext, useEffect, useRef, useState, useTransition } from "react"

import { discuss, doWithJob, markApplied, notAFit, type JobAction, type Sent } from "@/app/actions"
import { ChatJob, SendContext } from "@/components/conversation/send"
import { stepLabels } from "@/components/conversation/steps"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import type { DocumentKind } from "@/lib/applications/document"
import type { TaskEvent } from "@/lib/worker/tasks"

// The buttons that ask a model. Pressed in a chat they run there; on a page, in the job's own chat.
const actions: { label: string; action: JobAction; words: string }[] = [
  { label: "Resume", action: "resume", words: "Write a resume for" },
  { label: "Cover letter", action: "cover_letter", words: "Write a cover letter for" },
  { label: "CV", action: "cv", words: "Write a CV for" },
  { label: "ATS check", action: "ats", words: "Run the ATS check on my resume for" },
  { label: "Interview prep", action: "prep", words: "Prepare me for an interview for" },
]

/** Follows a task a page started in a job's chat, for the row that started it, until it ends. */
function useTaskOnRow(taskId: string | null, ended: (error?: string) => void) {
  const [step, setStep] = useState<string | null>(null)
  const whenEnded = useRef(ended)
  useEffect(() => {
    whenEnded.current = ended
  })
  useEffect(() => {
    if (!taskId) return
    const events = new EventSource(`/api/tasks/${taskId}`)
    events.onmessage = (message) => {
      const event = JSON.parse(message.data) as TaskEvent
      if (event.type === "step") setStep(event.name)
      else if (event.type === "end") {
        events.close()
        setStep(null)
        whenEnded.current(event.state === "failed" ? event.error : undefined)
      }
    }
    return () => events.close()
  }, [taskId])
  return step
}

/**
 * Everything that can be done with one job, as buttons. A button names the job and what to do with it, so the
 * work starts at once without a model first working out what was meant. In a chat it runs in that chat, and
 * "Not a fit" is said to the agent, which asks why. On a page the user stays: a button that asks a model runs in
 * the job's own chat and this row follows it, and "Not a fit" and "I applied" are written at once. Discuss
 * opens the job's chat, and is the one button that leaves the page.
 */
export function JobActions({
  job,
  reviewed,
  written,
  changed,
}: {
  job: { id: string; title: string; company: string }
  reviewed: boolean
  /** What is written for the job. The ATS check reads the resume, so it is a next step only once there is one. */
  written: DocumentKind[]
  /** Reads the job again once something done here changed it. Without it, the page is read again. */
  changed?: () => void
}) {
  const router = useRouter()
  const chat = useContext(SendContext)
  // Inside a conversation, which job it is about; null outside one.
  const inChat = useContext(ChatJob)
  const name = `"${job.title}" at ${job.company}`
  const all = [
    reviewed
      ? { label: "Review again", action: "review_again" as const, words: "Review again" }
      : { label: "Review", action: "review" as const, words: "Review" },
    ...actions.filter(({ action }) => action !== "ats" || written.includes("resume")),
  ]
  const unfit = `${name} (job ${job.id}) is not a fit for me.`
  const [refused, setRefused] = useState<string>()
  // The chat where steps this row asked for wait for the user's Go, when they cost more than the button named.
  const [waitingIn, setWaitingIn] = useState<string>()
  const [following, setFollowing] = useState<string | null>(null)
  const [working, work] = useTransition()
  const reread = changed ?? (() => router.refresh())
  const step = useTaskOnRow(following, (error) => {
    setFollowing(null)
    setRefused(error)
    reread()
  })

  const onPage = (start: () => Promise<Sent | void>) =>
    work(async () => {
      setRefused(undefined)
      setWaitingIn(undefined)
      const sent = await start()
      if (sent?.error) setRefused(sent.error)
      else if (sent?.waiting && sent.chat) setWaitingIn(sent.chat)
      else if (sent?.taskId) setFollowing(sent.taskId)
      else reread()
    })
  // In a chat that is busy there is no way to say anything yet, so the buttons wait.
  const busy = working || following !== null || (inChat !== null && chat === null)

  return (
    <div className="flex flex-wrap gap-1.5">
      {all.map(({ label, action, words }, index) => (
        <Button
          key={label}
          size="xs"
          // The first thing to do with a job is review it; once reviewed, it is to write for it.
          variant={index === (reviewed ? 1 : 0) ? "default" : "secondary"}
          disabled={busy}
          onClick={() =>
            chat
              ? chat.run(`${words} ${name}.`, (id) => doWithJob(id, action, job.id))
              : onPage(() => doWithJob(null, action, job.id))
          }
        >
          {label}
        </Button>
      ))}
      <Button
        size="xs"
        variant="secondary"
        disabled={busy}
        onClick={() =>
          chat
            ? chat.run(`I applied to ${name}.`, (id) => doWithJob(id, "applied", job.id))
            : onPage(() => markApplied(job.id))
        }
      >
        I applied
      </Button>
      <Button
        size="xs"
        variant="secondary"
        disabled={busy}
        onClick={() => (chat ? chat.say(unfit) : onPage(() => notAFit(job.id)))}
      >
        Not a fit
      </Button>
      {inChat?.jobId !== job.id && (
        <Button
          size="xs"
          variant="secondary"
          disabled={busy}
          onClick={() => onPage(() => discuss(job.id))}
        >
          Discuss
        </Button>
      )}
      {following && (
        <p
          role="status"
          className="flex w-full items-center gap-2 text-[13px] text-muted-foreground"
        >
          <Spinner className="size-3.5" />
          {(step && stepLabels[step]) ?? "Working"}
        </p>
      )}
      {waitingIn && (
        <p role="status" className="w-full text-[13px] text-muted-foreground">
          <Link href={`/chat/${waitingIn}`} className="underline underline-offset-3">
            Waiting for your Go in this job&apos;s chat
          </Link>
        </p>
      )}
      {refused && (
        <p role="alert" className="w-full text-sm text-destructive">
          {refused}
        </p>
      )}
    </div>
  )
}
