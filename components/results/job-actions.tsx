"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useContext, useEffect, useRef, useState, useTransition } from "react"

import { discuss, doWithJob, markApplied, notAFit, type JobAction, type Sent } from "@/app/actions"
import { ChatJob, SendContext } from "@/components/conversation/send"
import { stepLabels } from "@/components/conversation/steps"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import type { TaskEvent } from "@/lib/worker/tasks"

const actions: { label: string; action: JobAction; words: string }[] = [
  { label: "Resume", action: "resume", words: "Write a resume for" },
  { label: "Cover letter", action: "cover_letter", words: "Write a cover letter for" },
  { label: "CV", action: "cv", words: "Write a CV for" },
  { label: "ATS check", action: "ats", words: "Run the ATS check on my resume for" },
  { label: "Interview prep", action: "prep", words: "Prepare me for an interview for" },
]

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

export function JobActions({
  job,
  reviewed,
  changed,
}: {
  job: { id: string; title: string; company: string }
  reviewed: boolean
  changed?: () => void
}) {
  const router = useRouter()
  const chat = useContext(SendContext)
  const inChat = useContext(ChatJob)
  const name = `"${job.title}" at ${job.company}`
  const all = [
    reviewed
      ? { label: "Review again", action: "review_again" as const, words: "Review again" }
      : { label: "Review", action: "review" as const, words: "Review" },
    ...actions,
  ]
  const mainActionIndex = reviewed ? 1 : 0
  const unfit = `${name} (job ${job.id}) is not a fit for me.`
  const [refused, setRefused] = useState<string>()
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
  const busy = working || following !== null || (inChat !== null && chat === null)

  return (
    <div className="flex flex-wrap gap-1.5">
      {all.map(({ label, action, words }, index) => (
        <Button
          key={label}
          size="xs"
          variant={index === mainActionIndex ? "default" : "secondary"}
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
