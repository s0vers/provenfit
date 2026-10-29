import "server-only"

import { withTask } from "@/lib/tasks"

const HEADERS = {
  "User-Agent": "Provenfit/1.0 (personal job matcher)",
  Accept: "application/json",
}
const TIMEOUT_MS = 20_000

/** A job board API's JSON, asked for politely and given up on after 20 seconds, or when the task stops. */
export async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url, {
    headers: HEADERS,
    signal: withTask(AbortSignal.timeout(TIMEOUT_MS)),
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return (await response.json()) as T
}
