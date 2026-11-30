import { medianPrice, type RunUsage } from "@/lib/ai/budget"
import { reasonFor } from "@/lib/ai/check"
import type { Tier } from "@/lib/ai/provider"
import { query } from "@/lib/db/client"
import { samePage } from "@/lib/jobs/boards/site"
import { findJobByLink } from "@/lib/jobs/job"
import { jobRow, type JobListRow } from "@/lib/jobs/list"
import { runSkill } from "@/lib/skills"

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

export async function addJobs(
  given: Exclude<Given, { kind: "refused" }>,
  agreed: boolean,
): Promise<{ taskId?: string; error?: string; estimate?: Estimate }> {
  if (await runningTaskOfKind(kind)) return { error: addingAlready }
  if (given.kind !== "links")
    return { taskId: await startTask(kind, null, addOne(given), reasonFor) }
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

const addOne = (given: { kind: "one"; link: string } | { kind: "text"; text: string }) =>
  async function (task: TaskHandle) {
    const context = { unattended: false, taskId: task.id, signal: task.signal }
    const link = given.kind === "one" ? given.link : null
    task.step("read_posting", link ?? "the pasted posting")
    const read = await runSkill(
      "read_posting",
      given.kind === "one" ? { link: given.link } : { text: given.text },
      context,
    )
    if (read.kind !== "read_posting") return
    await task.result({ jobId: read.jobId })
    if (read.found) return
    task.step("review_job", read.title)
    await runSkill("review_job", { jobId: read.jobId }, context)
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
  row: JobListRow | null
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
    row: result && "jobId" in result ? await jobRow(result.jobId) : null,
    links: result && "links" in result ? await addedRows(result.links) : null,
    error: last.state === "failed" ? last.error : null,
    calls: last.calls,
    usd: last.usd,
  }
}
