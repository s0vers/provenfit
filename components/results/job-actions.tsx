"use client"

import { useRouter } from "next/navigation"
import { useContext, useState, useTransition } from "react"

import { discuss, doWithJob, markApplied, notAFit, type JobAction, type Sent } from "@/app/actions"
import { ChatJob, SendContext } from "@/components/conversation/send"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"

import { jobName } from "./job-path"

const actions: { label: string; action: JobAction; words: string }[] = [
  { label: "Resume", action: "resume", words: "Write a resume for" },
  { label: "Cover letter", action: "cover_letter", words: "Write a cover letter for" },
  { label: "CV", action: "cv", words: "Write a CV for" },
  { label: "ATS check", action: "ats", words: "Run the ATS check on my resume for" },
  { label: "Interview prep", action: "prep", words: "Prepare me for an interview for" },
]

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
  const name = jobName(job.title, job.company)
  const all = [
    reviewed
      ? { label: "Review again", action: "review_again" as const, words: "Review again" }
      : { label: "Review", action: "review" as const, words: "Review" },
    ...actions,
  ]
  const mainActionIndex = reviewed ? 1 : 0
  const unfit = `${name} (job ${job.id}) is not a fit for me.`
  const [refused, setRefused] = useState<string>()
  const [pressed, setPressed] = useState<string | null>(null)
  const [working, work] = useTransition()
  const reread = changed ?? (() => router.refresh())
  const here = inChat?.jobId === job.id ? chat : null
  const busy = working || (inChat !== null && chat === null)

  const press = (label: string, start: () => Promise<Sent | void>) => {
    if (busy) return
    setPressed(label)
    setRefused(undefined)
    work(async () => {
      const sent = await start()
      if (sent?.error) setRefused(sent.error)
      else if (sent?.chat) router.push(`/chat/${sent.chat}`)
      else reread()
    })
  }
  const shown = (label: string) => (
    <>
      {working && pressed === label && <Spinner data-icon="inline-start" />}
      {label}
    </>
  )

  return (
    <div className="flex flex-wrap gap-1.5">
      {all.map(({ label, action, words }, index) => (
        <Button
          key={label}
          size="xs"
          variant={index === mainActionIndex ? "default" : "secondary"}
          disabled={busy}
          onClick={() =>
            here
              ? here.run(`${words} ${name}.`, (id) => doWithJob(id, action, job.id))
              : press(label, () => doWithJob(null, action, job.id))
          }
        >
          {shown(label)}
        </Button>
      ))}
      <Button
        size="xs"
        variant="secondary"
        disabled={busy}
        onClick={() =>
          here
            ? here.run(`I applied to ${name}.`, (id) => doWithJob(id, "applied", job.id))
            : press("I applied", () => markApplied(job.id))
        }
      >
        {shown("I applied")}
      </Button>
      <Button
        size="xs"
        variant="secondary"
        disabled={busy}
        onClick={() => (here ? here.say(unfit) : press("Not a fit", () => notAFit(job.id)))}
      >
        {shown("Not a fit")}
      </Button>
      {inChat?.jobId !== job.id && (
        <Button
          size="xs"
          variant="secondary"
          disabled={busy}
          onClick={() => press("Discuss", () => discuss(job.id))}
        >
          {shown("Discuss")}
        </Button>
      )}
      {refused && (
        <p role="alert" className="w-full text-sm text-destructive">
          {refused}
        </p>
      )}
    </div>
  )
}
