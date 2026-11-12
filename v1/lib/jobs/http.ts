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

const MAX_CACHED = 2000
const responses = new Map<string, { at: number; body: Promise<unknown> }>()

/** getJson, reusing an answer younger than `maxAge`. A failed request is forgotten, so the next search asks again. */
export function cachedJson<T>(url: string, maxAge: number): Promise<T> {
  const hit = responses.get(url)
  if (hit && Date.now() - hit.at < maxAge) return hit.body as Promise<T>
  const body = getJson<T>(url)
  responses.delete(url)
  responses.set(url, { at: Date.now(), body })
  body.catch(() => {
    if (responses.get(url)?.body === body) responses.delete(url)
  })
  if (responses.size > MAX_CACHED)
    responses.delete(responses.keys().next().value!)
  return body
}
