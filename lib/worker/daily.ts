import { query } from "@/lib/db/client"
import { getSetting } from "@/lib/settings"
import { runSkill } from "@/lib/skills"
import { addMessage, newThread } from "@/lib/threads"
import { callTool } from "@/lib/tools"

// The run happens once the user's morning has started, so its report is fresh when they look.
const hourOfDay = 7

/** The date and hour it is now where the user is. */
function localNow(timeZone: string, now: Date) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  )
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) }
}

/** Whether the daily run should start: it is past the hour where the user is, and today has not had a run. */
export function isDue(now: Date, timeZone: string, lastRun: Date | null) {
  const { date, hour } = localNow(timeZone, now)
  return hour >= hourOfDay && (!lastRun || localNow(timeZone, lastRun).date !== date)
}

/** The day it is where the user is, as "14 Nov", which names the morning report's chat. */
const dayIn = (timeZone: string, now: Date) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone }).format(now)

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/**
 * Runs the daily search once if it is due, as a task, then puts its report in a chat of its own and sends a push
 * notification that opens it. A run that fails is recorded as failed and not tried again until tomorrow, so a
 * broken provider cannot be asked over and over.
 */
export async function runDailyIfDue(now = new Date()) {
  const timeZone = (await getSetting("timeZone")) ?? "UTC"
  const [last] = await query<{ created_at: Date }>(
    "select created_at from tasks where kind = 'daily_search' order by created_at desc limit 1",
  )
  if (!isDue(now, timeZone, last?.created_at ?? null)) return false

  const [task] = await query<{ id: string }>(
    "insert into tasks (kind, state, started_at) values ('daily_search', 'running', now()) returning id",
  )
  try {
    const report = await runSkill("daily_search", {}, { unattended: true, taskId: task.id })
    if (report.kind !== "daily_search")
      throw new Error("The daily search returned the wrong result.")
    await query(
      "update tasks set state = 'done', finished_at = now(), progress = $2 where id = $1",
      [task.id, JSON.stringify(report)],
    )
    const fresh = report.searches.reduce((sum, search) => sum + search.fresh, 0)
    const reviewed = report.searches.flatMap((search) => search.reviewed)
    // A chat a day that says nothing new would bury the chats the user started, so a quiet day makes none.
    // Its report stays on the task.
    if (!fresh && !reviewed.length) return true
    const chat = await newThread("report", `Morning report, ${dayIn(timeZone, now)}`)
    await addMessage(chat, "agent", "", report)

    const best = reviewed
      .map((one) => ({ ...one, proven: one.proof.filter((status) => status === "proven").length }))
      .sort((a, b) => b.proven / b.proof.length - a.proven / a.proof.length)[0]
    if (fresh > 0)
      await callTool("notify", {
        title: `${count(fresh, "new posting", "new postings")}, ${reviewed.length} reviewed`,
        message: best
          ? `Best: ${best.title} at ${best.company}, ${best.proven} of ${best.proof.length} proven.`
          : (report.stopped ?? "Open Provenfit to see them."),
        path: `/chat/${chat}`,
      })
  } catch (error) {
    await query(
      "update tasks set state = 'failed', finished_at = now(), error = $2 where id = $1",
      [task.id, error instanceof Error ? error.message : String(error)],
    )
  }
  return true
}
