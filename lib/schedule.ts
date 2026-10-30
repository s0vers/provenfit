import "server-only"

import type { Client } from "pg"

import { ownConnection } from "@/lib/db"

/** The first key of each scheduled job's advisory lock, so these locks cannot clash with any other on the database. */
const LOCK_SPACE = 0x70660001

export type ScheduledJob = {
  name: string
  /** How long after this process takes the job over its first run starts. */
  firstMs: number
  everyMs: number
  run: () => Promise<void>
}

export type Schedule = {
  owns: () => boolean
  /** Stops the timers and frees the job for another process. */
  stop: () => Promise<void>
}

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error)

/**
 * Runs the job on its schedule in the one process holding its advisory lock. Every other process asks again each
 * `retryMs`. When the owner exits or loses its connection, Postgres frees the lock and the next ask takes the job
 * over, so two web processes, or the worker next to npm run dev, never run it twice.
 */
export function scheduleOwned(
  job: ScheduledJob,
  { retryMs = 60_000 }: { retryMs?: number } = {}
): Schedule {
  let lock: Client | undefined
  let timers: NodeJS.Timeout[] = []
  let asking = false
  let busy = false
  let stopped = false

  const tick = async () => {
    if (busy) return
    busy = true
    try {
      await job.run()
    } catch (error) {
      console.error(`${job.name} failed: ${messageOf(error)}`)
    } finally {
      busy = false
    }
  }

  const release = (client: Client) => {
    for (const timer of timers) clearTimeout(timer)
    timers = []
    if (lock === client) lock = undefined
    return client.end().catch(() => undefined)
  }

  const ask = async () => {
    if (lock || asking || stopped) return
    asking = true
    let client: Client | undefined
    try {
      client = await ownConnection()
      const [{ owned }] = (
        await client.query<{ owned: boolean }>(
          "select pg_try_advisory_lock($1, hashtext($2)) as owned",
          [LOCK_SPACE, job.name]
        )
      ).rows
      if (!owned || stopped) {
        await client.end()
        return
      }
      const held = client
      lock = held
      held.on("error", (error) => {
        console.warn(`Lost the ${job.name} schedule: ${error.message}`)
        void release(held)
      })
      timers = [setTimeout(tick, job.firstMs), setInterval(tick, job.everyMs)]
      for (const timer of timers) timer.unref()
    } catch (error) {
      if (client && client !== lock) await client.end().catch(() => undefined)
      console.warn(
        `Could not ask for the ${job.name} schedule: ${messageOf(error)}`
      )
    } finally {
      asking = false
    }
  }

  void ask()
  const retry = setInterval(ask, retryMs)
  retry.unref()

  return {
    owns: () => lock !== undefined,
    stop: async () => {
      stopped = true
      clearInterval(retry)
      if (lock) await release(lock)
    },
  }
}

/** Which process runs the board refresh and the daily search. SCHEDULER=worker hands them to the worker. */
export type Role = "web" | "worker"

export const schedulesHere = (role: Role, env = process.env) =>
  role === "worker" || env.SCHEDULER !== "worker"

/**
 * Starts the board refresh and the daily search in this process, unless it is the web app and a worker runs them.
 * `boardLimit` caps the boards one refresh reads, for a trial run.
 */
export async function startSchedules(
  role: Role,
  { boardLimit }: { boardLimit?: number } = {}
): Promise<Schedule[]> {
  if (!schedulesHere(role)) return []
  const [{ scheduleDailySearch }, { scheduleBoardRefresh }] = await Promise.all(
    [import("@/lib/daily-search"), import("@/lib/jobs/ats")]
  )
  return [scheduleBoardRefresh({ limit: boardLimit }), scheduleDailySearch()]
}
