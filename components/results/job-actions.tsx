"use client"

import { useContext } from "react"

import { askInChat, doWithJob, doWithJobFromPage, type JobAction } from "@/app/actions"
import { SendContext } from "@/components/conversation/send"
import { Button } from "@/components/ui/button"

/** Where a job's own page is, for someone who wants it on a screen of its own. */
export const jobPath = (search: string, jobId: string) =>
  `/jobs/${encodeURIComponent(search)}/${jobId}`

const actions: { label: string; action: JobAction; words: string }[] = [
  { label: "Resume", action: "resume", words: "Write a resume for" },
  { label: "Cover letter", action: "cover_letter", words: "Write a cover letter for" },
  { label: "CV", action: "cv", words: "Write a CV for" },
  { label: "ATS check", action: "ats", words: "Run the ATS check on my resume for" },
  { label: "Interview prep", action: "prep", words: "Prepare me for an interview for" },
  { label: "I applied", action: "applied", words: "I applied to" },
]

/**
 * Everything that can be done with one job, as buttons. A button names the job and what to do with it, so
 * the work starts at once, in the conversation, without a model first working out what was meant. Outside
 * the conversation a button starts it there and takes the user to it. "Not a fit" is said to the agent
 * instead, because the reason matters and the agent asks for it.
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
  const chat = useContext(SendContext)
  const name = `"${job.title}" at ${job.company}`
  const all = [
    reviewed
      ? { label: "Review again", action: "review_again" as const, words: "Review again" }
      : { label: "Review", action: "review" as const, words: "Review" },
    ...actions,
  ]
  const unfit = `${name} (job ${job.id}, search "${search}") is not a fit for me.`
  return (
    <form className="flex flex-wrap gap-1.5">
      {all.map(({ label, action, words }, index) => (
        <Button
          key={label}
          size="xs"
          // The first thing to do with a job is review it; once reviewed, it is to write for it.
          variant={index === (reviewed ? 1 : 0) ? "default" : "secondary"}
          {...(chat
            ? {
                type: "button" as const,
                onClick: () =>
                  chat.run(`${words} ${name}.`, () => doWithJob(action, search, job.id)),
              }
            : {
                type: "submit" as const,
                formAction: doWithJobFromPage.bind(null, action, search, job.id),
              })}
        >
          {label}
        </Button>
      ))}
      <Button
        size="xs"
        variant="secondary"
        {...(chat
          ? { type: "button" as const, onClick: () => chat.say(unfit) }
          : { type: "submit" as const, formAction: askInChat.bind(null, unfit) })}
      >
        Not a fit
      </Button>
    </form>
  )
}
