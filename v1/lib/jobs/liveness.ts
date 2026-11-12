import "server-only"

import type { PostingCheck } from "@/lib/domain"
import {
  PrivateAddressError,
  publicFetch,
  type PublicResponse,
} from "@/lib/jobs/public-fetch"
import { regionalBoards } from "@/lib/jobs/regional-boards"
import { store } from "@/lib/store"
import { withTask } from "@/lib/tasks"

export type Liveness = Omit<PostingCheck, "checkedAt">

const CLOSED_PHRASES = [
  "no longer accepting applications",
  "no longer available",
  "no longer active",
  "job has expired",
  "job is closed",
  "job has been closed",
  "position has been filled",
  "position is closed",
  "posting has expired",
  "posting is closed",
  "this job is no longer",
]

const MAX_HOPS = 3
export const TIMEOUT_MS = 12_000
const BODY_LIMIT = 400_000
export const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36",
  Accept: "text/html,application/xhtml+xml",
}

const trimPath = (path: string) => path.replace(/\/+$/, "").toLowerCase() || "/"

/** A redirect to a shorter path on the same site, such as a job page sent to /jobs or the company page, means it closed. */
function redirectedAway(from: URL, to: URL) {
  if (to.host.replace(/^www\./, "") !== from.host.replace(/^www\./, ""))
    return false
  const a = trimPath(from.pathname)
  const b = trimPath(to.pathname)
  return a !== b && b.split("/").length < a.split("/").length
}

async function readText(response: PublicResponse) {
  const reader = response.body?.getReader()
  if (!reader) return ""
  const decoder = new TextDecoder()
  let text = ""
  while (text.length < BODY_LIMIT) {
    const { value, done } = await reader.read()
    if (done) break
    text += decoder.decode(value, { stream: true })
  }
  await reader.cancel().catch(() => undefined)
  return text
}

/** Checks many postings at once, two at a time per site, since boards rate-limit (Jobicy answers 429 at ten). */
export async function checkPostings(
  urls: string[],
  perHost = 2
): Promise<Liveness[]> {
  const results: Liveness[] = new Array(urls.length)
  const byHost = new Map<string, number[]>()
  urls.forEach((url, i) => {
    const host = URL.canParse(url) ? new URL(url).host : ""
    byHost.set(host, [...(byHost.get(host) ?? []), i])
  })
  await Promise.all(
    [...byHost.values()].flatMap((queue) =>
      Array.from({ length: perHost }, async () => {
        for (let i = queue.shift(); i !== undefined; i = queue.shift())
          results[i] = await checkPosting(urls[i])
      })
    )
  )
  return results
}

const request = (url: URL, method: "HEAD" | "GET") =>
  publicFetch(url, {
    method,
    redirect: "manual",
    headers: HEADERS,
    signal: withTask(AbortSignal.timeout(TIMEOUT_MS)),
  })

/**
 * HEAD first: some boards (Himalayas) refuse a scripted GET with 403 but answer HEAD honestly, redirecting a
 * closed job to /jobs. The GET only reads the page for closed-job wording, and a refused GET trusts the HEAD.
 */
const discard = (response: PublicResponse) =>
  response.body?.cancel().catch(() => undefined)

export async function checkPosting(url: string): Promise<Liveness> {
  if (!URL.canParse(url)) return { status: "unknown", reason: "not a link" }
  for (const board of regionalBoards) {
    const id = url.match(board.link)?.[1]
    if (id) return board.check(id, url)
  }
  let current = new URL(url)
  try {
    for (let hop = 0; hop <= MAX_HOPS; hop++) {
      const head = await request(current, "HEAD").catch((error) => {
        if (error instanceof PrivateAddressError) throw error
        return null
      })
      const headOk = head?.ok ?? false
      const response =
        head &&
        (head.status === 404 ||
          head.status === 410 ||
          (head.status >= 300 && head.status < 400))
          ? head
          : await request(current, "GET")
      if (head && head !== response) await discard(head)
      // Only the final OK page is read; every other response is released here.
      if (!response.ok || response.status >= 300) await discard(response)
      if (
        headOk &&
        !response.ok &&
        !(response.status >= 300 && response.status < 400)
      )
        return { status: "open", reason: `HEAD ${head!.status}` }
      if (response.status === 404 || response.status === 410)
        return { status: "closed", reason: `HTTP ${response.status}` }
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location")
        if (!location)
          return {
            status: "unknown",
            reason: `HTTP ${response.status} without a location`,
          }
        const next = new URL(location, current)
        if (redirectedAway(current, next))
          return { status: "closed", reason: `redirects to ${next.pathname}` }
        current = next
        continue
      }
      if (!response.ok)
        return { status: "unknown", reason: `HTTP ${response.status}` }
      const text = (await readText(response)).toLowerCase()
      const phrase = CLOSED_PHRASES.find((p) => text.includes(p))
      return phrase
        ? { status: "closed", reason: `page says "${phrase}"` }
        : { status: "open", reason: `HTTP ${response.status}` }
    }
    return { status: "unknown", reason: "too many redirects" }
  } catch (error) {
    if (error instanceof PrivateAddressError)
      return { status: "unknown", reason: "private address" }
    return {
      status: "unknown",
      reason: error instanceof Error ? error.name : "request failed",
    }
  }
}

const RECHECK_AFTER_MS = 10 * 60 * 1000

/** Checks a stored posting again and keeps the result on its job, reusing a check from the last ten minutes. */
export async function recheckPosting(
  jobId: string
): Promise<PostingCheck | null> {
  const [url, checks] = await Promise.all([
    store.jobUrl(jobId),
    store.postingChecks([jobId]),
  ])
  const last = checks.get(jobId)
  if (!url) return null
  if (last && Date.now() - Date.parse(last.checkedAt) < RECHECK_AFTER_MS)
    return last
  const check: PostingCheck = {
    ...(await checkPosting(url)),
    checkedAt: new Date().toISOString(),
  }
  await store.savePostingChecks([{ jobId, check }])
  return check
}
