"use client"

import { useRouter } from "next/navigation"
import { useEffect, useState, useTransition } from "react"

import { addJob, loadJobRow, type AddedJob } from "@/app/actions"
import { stepLabels } from "@/components/conversation/steps"
import { JobRow } from "@/components/results/job-row"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import type { JobListRow } from "@/lib/jobs/list"
import type { TaskEvent } from "@/lib/worker/tasks"

const dollars = (usd: number) => (usd > 0 && usd < 0.01 ? "under $0.01" : `$${usd.toFixed(2)}`)

/**
 * Adds one job from a link or a posting's text. It runs as a task, so leaving the page does not stop it; the card
 * follows it, shows the job's row as soon as it is stored, and when the review is done, what it all cost.
 */
export function AddJob({ last }: { last: AddedJob | null }) {
  const router = useRouter()
  const [value, setValue] = useState("")
  // What was last sent, so a failed add can be tried again without pasting it again.
  const [sent, setSent] = useState("")
  const [started, setStarted] = useState<string | null>(null)
  const [refused, setRefused] = useState<string>()
  const [step, setStep] = useState<string | null>(null)
  const [row, setRow] = useState<JobListRow | null>(null)
  const [sending, send] = useTransition()

  // The task this card started, or one still running when the page was opened.
  const following = started ?? (last?.running ? last.taskId : null)
  useEffect(() => {
    if (!following) return
    const events = new EventSource(`/api/tasks/${following}`)
    events.onmessage = async (message) => {
      const event = JSON.parse(message.data) as TaskEvent
      if (event.type === "step") setStep(event.name)
      else if (event.type === "result") setRow(await loadJobRow(event.jobId))
      else if (event.type === "end") {
        events.close()
        setStarted(null)
        setStep(null)
        setRow(null)
        // The page reads the ended task again: the job reviewed, what it cost, or why it failed.
        router.refresh()
      }
    }
    return () => events.close()
  }, [following, router])

  const add = (text: string) =>
    send(async () => {
      setRefused(undefined)
      const answer = await addJob(text)
      if (answer.error) setRefused(answer.error)
      else if (answer.taskId) {
        setStarted(answer.taskId)
        setSent(text)
        setValue("")
      }
    })

  const running = following !== null
  const shown = running ? row : (last?.row ?? null)
  const failed = !running && !refused ? last?.error : null

  return (
    <section
      aria-label="Add a job"
      className="flex flex-col gap-3 rounded-card bg-card p-4 shadow-card"
    >
      <form
        className="flex items-start gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          add(value)
        }}
      >
        <Textarea
          aria-label="A link to a job, or its posting"
          placeholder="Paste a link to a job, or the posting's text"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          className="max-h-40 min-h-10 flex-1"
          rows={1}
        />
        <Button type="submit" disabled={sending || running || !value.trim()}>
          Add
        </Button>
      </form>
      {running && (
        <p role="status" className="flex items-center gap-2 text-[13px] text-muted-foreground">
          <Spinner className="size-3.5" />
          {(step && stepLabels[step]) ?? "Adding the job"}
        </p>
      )}
      {refused && (
        <p role="alert" className="text-sm text-destructive">
          {refused}
        </p>
      )}
      {failed && (
        <div className="flex items-center gap-3">
          <p role="alert" className="min-w-0 flex-1 text-sm text-destructive">
            {failed}
          </p>
          {sent && (
            <Button size="sm" variant="secondary" disabled={sending} onClick={() => add(sent)}>
              Try again
            </Button>
          )}
        </div>
      )}
      {shown && (
        <div className="px-2">
          <JobRow job={{ ...shown, unfit: shown.shelf === "unfit" }} />
        </div>
      )}
      {!running && last && !failed && shown && (
        <p className="text-xs text-muted-foreground tabular-nums">
          {last.calls === 0
            ? "Already found, so nothing was spent"
            : last.usd === null
              ? "Read and reviewed"
              : `Read and reviewed for ${dollars(last.usd)}`}
        </p>
      )}
    </section>
  )
}
