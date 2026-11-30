"use client"

import { useRouter } from "next/navigation"
import { useEffect, useRef, useState, useTransition } from "react"

import { addJob, loadAdded, loadJobRow, stopAdding } from "@/app/actions"
import { HeldActions, HeldCard } from "@/components/conversation/held"
import { stepLabels } from "@/components/conversation/steps"
import { JobRow } from "@/components/results/job-row"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { Textarea } from "@/components/ui/textarea"
import { dollars } from "@/lib/ai/prices"
import type { JobListRow } from "@/lib/jobs/list"
import type { AddedJob, AddedRow, Estimate } from "@/lib/worker/add-jobs"
import type { AddedLink, TaskEvent } from "@/lib/worker/tasks"

const shownRow = (row: JobListRow) => (
  <div className="px-2">
    <JobRow job={{ ...row, unfit: row.shelf === "unfit" }} opensChat />
  </div>
)

function AddedByYou({ first }: { first: Added }) {
  const [shown, setShown] = useState(first)
  const [loading, load] = useTransition()
  const more = () =>
    load(async () => {
      const page = await loadAdded(shown.rows.length)
      setShown((before) => {
        const seen = new Set(before.rows.map((row) => row.jobId))
        return {
          rows: [...before.rows, ...page.rows.filter((row) => !seen.has(row.jobId))],
          more: page.more,
        }
      })
    })
  if (!shown.rows.length) return null
  return (
    <section aria-label="Added by you" className="flex flex-col gap-1">
      <h3 className="px-2 text-[13px] font-medium text-muted-foreground">Added by you</h3>
      {shown.rows.map((row) => (
        <div key={row.jobId}>{shownRow(row)}</div>
      ))}
      {shown.more && (
        <Button
          size="sm"
          variant="secondary"
          className="self-start"
          disabled={loading}
          onClick={more}
        >
          {loading && <Spinner data-icon="inline-start" />}
          More
        </Button>
      )}
    </section>
  )
}

const settled = (one: AddedLink) => one.state !== "waiting" && one.state !== "reading"

function AddedLinks({ links, running }: { links: AddedRow[]; running: boolean }) {
  return (
    <ul aria-label="Links added" className="flex flex-col gap-1">
      {links.map((one) => (
        <li key={one.link} className="flex flex-col gap-1">
          {one.row && shownRow(one.row)}
          {(!one.row || one.error) && (
            <p className="flex min-w-0 items-center gap-3 px-2 text-[13px]">
              {!one.row && (
                <span className="min-w-0 flex-1 truncate text-muted-foreground">{one.link}</span>
              )}
              {one.error ? (
                <span role="alert" className="text-destructive">
                  {one.error}
                </span>
              ) : !running ? (
                <span className="text-muted-foreground">Not read</span>
              ) : one.state === "reading" ? (
                <span className="flex items-center gap-2 text-muted-foreground">
                  <Spinner className="size-3.5" />
                  Reading
                </span>
              ) : (
                <span className="text-muted-foreground">Waiting</span>
              )}
            </p>
          )}
        </li>
      ))}
    </ul>
  )
}

function batchSummary(last: AddedJob, links: AddedRow[]) {
  const count = (state: AddedLink["state"]) => links.filter((one) => one.state === state).length
  const parts = [
    count("added") && `${count("added")} read and reviewed`,
    count("found") && `${count("found")} already found`,
    links.length - count("added") - count("found") &&
      `${links.length - count("added") - count("found")} not added`,
  ].filter(Boolean)
  const spent =
    last.calls === 0 ? "Nothing was spent" : last.usd === null ? null : `Spent ${dollars(last.usd)}`
  return [parts.join(", "), spent].filter(Boolean).join(". ")
}

type Added = Awaited<ReturnType<typeof loadAdded>>

export function AddJob({ last, added }: { last: AddedJob | null; added: Added }) {
  const router = useRouter()
  const [value, setValue] = useState("")
  const [sent, setSent] = useState("")
  const [started, setStarted] = useState<string | null>(null)
  const [refused, setRefused] = useState<string>()
  const [step, setStep] = useState<string | null>(null)
  const [row, setRow] = useState<JobListRow | null>(null)
  const [links, setLinks] = useState<AddedRow[] | null>(null)
  const [estimate, setEstimate] = useState<(Estimate & { said: string }) | null>(null)
  const [stopping, setStopping] = useState(false)
  const [sending, send] = useTransition()
  const rows = useRef(new Map<string, { state: string; row: JobListRow | null }>())

  const following = started ?? (last?.running ? last.taskId : null)
  useEffect(() => {
    if (!following) return
    const events = new EventSource(`/api/tasks/${following}`)
    const load = async (given: AddedLink[]) => {
      for (const one of given)
        if (one.jobId && settled(one) && rows.current.get(one.jobId)?.state !== one.state)
          rows.current.set(one.jobId, { state: one.state, row: await loadJobRow(one.jobId) })
      setLinks(
        given.map((one) => ({
          ...one,
          row: one.jobId ? (rows.current.get(one.jobId)?.row ?? null) : null,
        })),
      )
    }
    events.onmessage = async (message) => {
      const event = JSON.parse(message.data) as TaskEvent
      if (event.type === "step") setStep(event.name)
      else if (event.type === "result")
        if ("jobId" in event.result) setRow(await loadJobRow(event.result.jobId))
        else await load(event.result.links)
      else if (event.type === "end") {
        events.close()
        setStarted(null)
        setStep(null)
        setRow(null)
        setLinks(null)
        setStopping(false)
        rows.current.clear()
        router.refresh()
      }
    }
    return () => events.close()
  }, [following, router])

  const add = (said: string, agreed = false) =>
    send(async () => {
      setRefused(undefined)
      const answer = await addJob(said, agreed)
      setEstimate(answer.estimate ? { ...answer.estimate, said } : null)
      if (answer.error) setRefused(answer.error)
      else if (answer.taskId) {
        setStarted(answer.taskId)
        setSent(said)
        setValue("")
      }
    })

  const running = following !== null
  const before = estimate ? null : last
  const batch = running ? links : (before?.links ?? null)
  const shown = running ? row : (before?.row ?? null)
  const failed = !running && !refused ? before?.error : null
  const done = batch?.filter(settled).length ?? 0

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
          placeholder="Paste a link to a job or the posting's text, or up to ten links, one per line"
          value={value}
          onChange={(event) => {
            setValue(event.target.value)
            setEstimate(null)
          }}
          className="max-h-40 min-h-10 flex-1"
          rows={1}
        />
        <Button type="submit" disabled={sending || running || !value.trim()}>
          Add
        </Button>
      </form>
      {estimate && (
        <>
          {estimate.found.length > 0 && (
            <div className="flex flex-col gap-1">
              <h3 className="px-2 text-[13px] font-medium text-muted-foreground">Already found</h3>
              {estimate.found.map((found) => (
                <div key={found.jobId}>{shownRow(found)}</div>
              ))}
            </div>
          )}
          <HeldActions
            value={{ go: () => add(estimate.said, true), cancel: () => setEstimate(null) }}
          >
            <HeldCard
              live
              steps={estimate.reading.map((link) => ({
                name: "add_job",
                held: { usd: estimate.each, about: link, state: "waiting" },
              }))}
            />
          </HeldActions>
        </>
      )}
      {running && (
        <div className="flex items-center gap-3">
          <p
            role="status"
            className="flex flex-1 items-center gap-2 text-[13px] text-muted-foreground tabular-nums"
          >
            <Spinner className="size-3.5" />
            {batch
              ? stopping
                ? "Stopping"
                : `Adding ${done} of ${batch.length} links`
              : ((step && stepLabels[step]) ?? "Adding the job")}
          </p>
          {batch && (
            <Button
              size="sm"
              variant="secondary"
              disabled={stopping}
              onClick={() => {
                setStopping(true)
                void stopAdding()
              }}
            >
              Stop
            </Button>
          )}
        </div>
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
      {batch && <AddedLinks links={batch} running={running} />}
      {!running && last && batch && (
        <p className="text-xs text-muted-foreground tabular-nums">{batchSummary(last, batch)}</p>
      )}
      {!batch && shown && shownRow(shown)}
      {!running && last && !batch && !failed && shown && (
        <p className="text-xs text-muted-foreground tabular-nums">
          {last.calls === 0
            ? "Already found, so nothing was spent"
            : last.usd === null
              ? "Read and reviewed"
              : `Read and reviewed for ${dollars(last.usd)}`}
        </p>
      )}
      <AddedByYou key={added.rows.map((row) => row.jobId).join()} first={added} />
    </section>
  )
}
