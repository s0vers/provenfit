"use client"

import { useContext } from "react"

import { askInChat } from "@/app/actions"
import { SendContext } from "@/components/conversation/send"
import { Button } from "@/components/ui/button"

/** Where a job's own page is, for someone who wants it on a screen of its own. */
export const jobPath = (search: string, jobId: string) =>
  `/jobs/${encodeURIComponent(search)}/${jobId}`

/**
 * Everything that can be done with one job, as buttons. Each is the user's next message in the conversation,
 * where the work runs and its result is shown, so nothing about a job needs typing or leaving the chat. The
 * ids in the message say exactly which job is meant. Outside the conversation a button says it there and
 * takes the user to it.
 */
export function JobActions({
  search,
  job,
  reviewed,
}: {
  search: string
  job: { id: string; title: string; company: string }
  reviewed: boolean
}) {
  const send = useContext(SendContext)
  const about = `"${job.title}" at ${job.company} (job ${job.id}, search "${search}")`
  const actions: { label: string; say: string; main?: boolean }[] = [
    reviewed
      ? { label: "Review again", say: `Review ${about} again.` }
      : { label: "Review", say: `Review ${about}.`, main: true },
    { label: "Resume", say: `Write a resume for ${about}.`, main: reviewed },
    { label: "Cover letter", say: `Write a cover letter for ${about}.` },
    { label: "CV", say: `Write a CV for ${about}.` },
    { label: "ATS check", say: `Run the ATS check on my resume for ${about}.` },
    { label: "Interview prep", say: `Prepare me for an interview for ${about}.` },
    { label: "I applied", say: `I applied to ${about}.` },
    { label: "Not a fit", say: `${about} is not a fit for me.` },
  ]
  return (
    <form className="flex flex-wrap gap-1.5">
      {actions.map(({ label, say, main }) => (
        <Button
          key={label}
          size="xs"
          variant={main ? "default" : "secondary"}
          {...(send
            ? { type: "button" as const, onClick: () => send(say) }
            : { type: "submit" as const, formAction: askInChat.bind(null, say) })}
        >
          {label}
        </Button>
      ))}
    </form>
  )
}
