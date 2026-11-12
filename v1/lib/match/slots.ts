import "server-only"

import { AsyncLocalStorage } from "node:async_hooks"

import { currentTask } from "@/lib/tasks/context"

/**
 * How many writes and reviews may run at once in this process: a search's reviews, a review started from the
 * list, Write, paste, and the application page's fit review all share it. 4 is the review concurrency searches
 * were tuned at against provider rate limits, so a search on its own runs as before. It also keeps the database
 * pool's 10 connections from draining: each holder searches the facts once per requirement, and the task runner's
 * heartbeats and events still need connections of their own.
 */
export const MODEL_SLOTS = 4

type Slots = { free: number; waiting: (() => void)[] }

// On globalThis, like the task runner: every copy of this module must count against the same slots.
const globalForSlots = globalThis as unknown as {
  provenfitModelSlots?: Slots
  provenfitHoldsSlot?: AsyncLocalStorage<true>
}
const slots = (globalForSlots.provenfitModelSlots ??= {
  free: MODEL_SLOTS,
  waiting: [],
})
const holding = (globalForSlots.provenfitHoldsSlot ??=
  new AsyncLocalStorage<true>())

/** Resolves with the slot's release once one is free, or rejects when the signal aborts first. */
function acquire(signal?: AbortSignal): Promise<() => void> {
  signal?.throwIfAborted()
  let released = false
  // A freed slot goes straight to the longest waiter, so a burst of new work cannot overtake it.
  const release = () => {
    if (released) return
    released = true
    const next = slots.waiting.shift()
    if (next) next()
    else slots.free++
  }
  if (slots.free > 0) {
    slots.free--
    return Promise.resolve(release)
  }
  return new Promise((resolve, reject) => {
    const grant = () => {
      signal?.removeEventListener("abort", abort)
      resolve(release)
    }
    const abort = () => {
      slots.waiting.splice(slots.waiting.indexOf(grant), 1)
      reject(signal!.reason)
    }
    slots.waiting.push(grant)
    signal?.addEventListener("abort", abort, { once: true })
  })
}

/**
 * Runs work in one of the shared slots, waiting for one first. Take it before the work opens database connections,
 * so waiting work holds none. Work that already holds a slot runs straight away, so a review or write nested in a
 * paste, or a write inside a search, cannot wait on itself. A cancel stops the wait, and frees a held slot at once
 * even if the work ignores its signal.
 */
export async function withModelSlot<T>(work: () => Promise<T>): Promise<T> {
  if (holding.getStore()) return work()
  const signal = currentTask()?.signal
  const release = await acquire(signal)
  signal?.addEventListener("abort", release, { once: true })
  try {
    return await holding.run(true, work)
  } finally {
    signal?.removeEventListener("abort", release)
    release()
  }
}
