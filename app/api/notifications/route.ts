import { connection } from "next/server"

import { dailyNotice, type DailyNotice } from "@/lib/daily-search"
import { store } from "@/lib/store"

const DAY = 24 * 60 * 60 * 1000

/**
 * Notices for daily runs that finished after `since` (an ISO time), oldest first. The Windows notifier polls
 * this and keeps the newest `at` it showed, so each run is announced once. Without `since`, the last day.
 */
export async function GET(request: Request) {
  await connection()
  const raw = new URL(request.url).searchParams.get("since")
  const since =
    raw && !Number.isNaN(Date.parse(raw))
      ? new Date(raw)
      : new Date(Date.now() - DAY)
  const runs = await store.scheduledRunsSince(since)
  const notices = runs
    .map(dailyNotice)
    .filter((n): n is DailyNotice => n !== null)
  return Response.json({ notices })
}
