import { medianPrice, type RunUsage } from "@/lib/ai/budget"
import { reasonFor } from "@/lib/ai/check"
import type { Tier } from "@/lib/ai/provider"
import { query } from "@/lib/db/client"
import { samePage } from "@/lib/jobs/boards/site"
import { findJobByLink, findPastedJob, markAdded, pinJob, storedPosting } from "@/lib/jobs/job"
import { addedJobs } from "@/lib/jobs/added"
import { jobRow, type JobListRow } from "@/lib/jobs/list"
import { runSkill } from "@/lib/skills"
import { pastedKey } from "@/lib/skills/read-posting"
import { addCard, addMessage, adoptForJob, deleteThread, jobThread, newThread } from "@/lib/threads"

import {
  lastTaskOfKind,
  runningTaskOfKind,
  startTask,
  stopTask,
  type AddedLink,
  type TaskHandle,
} from "./tasks"

const kind = "add_job"
const mostLinks = 10
const atOnce = 3
const runsCounted = 5
const typical: Partial<Record<Tier, { input: number; output: number }>> = {
  fast: { input: 8500, output: 500 },
  smart: { input: 2000, output: 800 },
}

const notAPosting = "Paste a link to the posting, or its whole text."
const tooMany = "Add up to ten links at a time."
const addingAlready = "Provenfit is still adding the last job."
const stopped = "Stopped."
const noPosting = "No posting could be read from that link."

export type Given =
  | { kind: "one"; link: string }
  | { kind: "text"; text: string }
  | { kind: "links"; links: string[] }
  | { kind: "refused"; error: string }

const isLink = (line: string) => /^https?:\/\/\S+$/i.test(line)

const pageOf = (link: string) => (URL.canParse(link) ? samePage(new URL(link)) : link)

export function linksIn(said: string): Given {
  const value = said.trim()
  const lines = value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  if (lines.length && lines.every(isLink)) {
    const pages = new Map<string, string>()
    for (const line of lines) if (!pages.has(pageOf(line))) pages.set(pageOf(line), line)
    const links = [...pages.values()]
    if (links.length > mostLinks) return { kind: "refused", error: tooMany }
    return links.length === 1 ? { kind: "one", link: links[0] } : { kind: "links", links }
  }
  return value.length < 200
    ? { kind: "refused", error: notAPosting }
    : { kind: "text", text: value }
}

async function estimateEach(): Promise<number | null> {
  const rows = await query<{
    task_id: string
    links: number
    tier: Tier
    input: number
    output: number
    cache_read: number
    cache_write: number
  }>(
    `with runs as (
       select id, case when result ? 'links'
         then (select count(*)::int from jsonb_array_elements(result->'links') as link
               where link->>'state' in ('added', 'failed'))
         else 1 end as links
       from tasks
       where kind = $1 and exists (select 1 from model_calls where task_id = tasks.id)
       order by created_at desc limit $2
     )
     select runs.id as task_id, runs.links, tier,
            sum(input_tokens)::int as input, sum(output_tokens)::int as output,
            sum(cache_read_tokens)::int as cache_read, sum(cache_write_tokens)::int as cache_write
     from model_calls join runs on model_calls.task_id = runs.id
     where runs.links > 0
     group by runs.id, runs.links, tier`,
    [kind, runsCounted],
  )
  const runs = new Map<string, RunUsage>()
  for (const row of rows)
    runs.set(row.task_id, {
      ...runs.get(row.task_id),
      [row.tier]: {
        inputTokens: row.input / row.links,
        outputTokens: row.output / row.links,
        cacheReadTokens: row.cache_read / row.links,
        cacheWriteTokens: row.cache_write / row.links,
      },
    })
  return medianPrice([...runs.values()], typical)
}

export type Estimate = { found: JobListRow[]; reading: string[]; each: number | null }

export type Adding = { taskId?: string; chat?: string; error?: string; estimate?: Estimate }

export async function addJobs(
  given: Exclude<Given, { kind: "refused" }>,
  agreed: boolean,
): Promise<Adding> {
  if (given.kind !== "links") return addInChat(given)
  if (await runningTaskOfKind(kind)) return { error: addingAlready }
  const known = await Promise.all(given.links.map(findJobByLink))
  const reading = given.links.filter((_, index) => !known[index])
  if (reading.length && !agreed) {
    const rows = await Promise.all(known.map((jobId) => (jobId ? jobRow(jobId) : null)))
    return {
      estimate: {
        found: rows.filter((row) => row !== null),
        reading,
        each: await estimateEach(),
      },
    }
  }
  const first = given.links.map((_, index) => index).sort((a, b) => +!known[a] - +!known[b])
  return { taskId: await startTask(kind, null, addMany(given.links, first), reasonFor) }
}

type One = { kind: "one"; link: string } | { kind: "text"; text: string }

async function addInChat(given: One): Promise<Adding> {
  const known =
    given.kind === "one"
      ? await findJobByLink(given.link)
      : await findPastedJob(pastedKey(given.text))
  if (known && (await storedPosting(known))) {
    await pinJob(known, true)
    await markAdded(known)
    const chat = await jobThread(known)
    if (chat) return { chat }
  }
  const chat = await newThread("general", "")
  const said =
    given.kind === "one"
      ? `Add this job: ${given.link}`
      : `Add this job:

${given.text}`
  const taskId = await startTask(kind, chat, addOne(chat, given), reasonFor, {
    first: async () => {
      await addMessage(chat, "user", said)
      return true
    },
  })
  if (!taskId) {
    await deleteThread(chat)
    return { error: addingAlready }
  }
  return { chat, taskId }
}

const addOne = (chat: string, given: One) =>
  async function (task: TaskHandle) {
    const context = { unattended: false, taskId: task.id, signal: task.signal }
    const run = async (name: string, input: Record<string, unknown>, detail: string) => {
      task.step(name, detail)
      try {
        const result = await runSkill(name, input, context)
        await addCard(chat, name, input, result)
        return result
      } catch (error) {
        await addMessage(chat, "agent", "", undefined, {
          tool: {
            name,
            input,
            output: task.signal.aborted ? stopped : reasonFor(error),
            failed: true,
          },
        })
        throw error
      }
    }
    const read = await run(
      "read_posting",
      given.kind === "one" ? { link: given.link } : { text: given.text },
      given.kind === "one" ? given.link : "the pasted posting",
    )
    if (read.kind !== "read_posting") return
    await task.result({ jobId: read.jobId })
    await adoptForJob(chat, read.jobId)
    if (!read.found) await run("review_job", { jobId: read.jobId }, read.title)
  }

const addMany = (links: string[], order: number[]) =>
  async function (task: TaskHandle) {
    const context = { unattended: false, taskId: task.id, signal: task.signal }
    const shown: AddedLink[] = links.map((link) => ({ link, state: "waiting" }))
    let saving = Promise.resolve()
    const change = (index: number, to: Partial<AddedLink>) => {
      shown[index] = { ...shown[index], ...to }
      const links = shown.map((one) => ({ ...one }))
      saving = saving.then(() => task.result({ links }))
      return saving
    }
    const add = async (index: number) => {
      await change(index, { state: "reading" })
      try {
        const read = await runSkill("read_posting", { link: links[index] }, context)
        if (read.kind !== "read_posting")
          return await change(index, { state: "failed", error: noPosting })
        await change(index, { jobId: read.jobId })
        if (!read.found) await runSkill("review_job", { jobId: read.jobId }, context)
        await change(index, { state: read.found ? "found" : "added" })
      } catch (error) {
        const why = task.signal.aborted ? stopped : reasonFor(error)
        await change(index, { state: "failed", error: why })
      }
    }
    const queue = [...order]
    const readNext = async () => {
      while (queue.length && !task.signal.aborted) await add(queue.shift()!)
    }
    await change(0, {})
    await Promise.all(Array.from({ length: atOnce }, readNext))
    await saving
    task.signal.throwIfAborted()
  }

export async function stopAdding() {
  const running = await runningTaskOfKind(kind)
  if (running) stopTask(running)
}

export type AddedRow = AddedLink & { row: JobListRow | null }

export type AddedJob = {
  taskId: string
  running: boolean
  links: AddedRow[] | null
  error: string | null
  calls: number
  usd: number | null
}

const addedRows = (links: AddedLink[]) =>
  Promise.all(
    links.map(async (one) => ({ ...one, row: one.jobId ? await jobRow(one.jobId) : null })),
  )

export async function lastAddedJob(): Promise<AddedJob | null> {
  const last = await lastTaskOfKind(kind)
  if (!last) return null
  const { result } = last
  return {
    taskId: last.id,
    running: last.state === "running",
    links: result && "links" in result ? await addedRows(result.links) : null,
    error: last.state === "failed" ? last.error : null,
    calls: last.calls,
    usd: last.usd,
  }
}

export type AddState = "reviewing" | "failed" | null

export async function addedWithState(from: number) {
  const page = await addedJobs(from)
  const states = await query<{ job_id: string; running: boolean; failed: boolean }>(
    `select t.subject_id as job_id,
            exists (select 1 from tasks k where k.thread_id = t.id and k.state = 'running') as running,
            coalesce((select k.state = 'failed' from tasks k where k.thread_id = t.id and k.kind = $2
                      order by k.created_at desc limit 1), false) as failed
     from threads t where t.kind = 'job' and t.subject_id = any($1::uuid[])`,
    [page.rows.map((row) => row.jobId), kind],
  )
  const of = new Map(states.map((one) => [one.job_id, one]))
  return {
    more: page.more,
    rows: page.rows.map((row) => {
      const known = of.get(row.jobId)
      const state: AddState = known?.running
        ? "reviewing"
        : known?.failed && row.proof === null
          ? "failed"
          : null
      return { ...row, state }
    }),
  }
}
