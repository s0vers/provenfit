import { query } from "@/lib/db/client"
import { getSetting } from "@/lib/settings"
import { learnSoon } from "@/lib/learning/from-use"
import { runSkill } from "@/lib/skills"
import { addMessage, newThread } from "@/lib/threads"
import { callTool } from "@/lib/tools"

const morningHour = 7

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

export function isDue(now: Date, timeZone: string, lastRun: Date | null) {
  const { date, hour } = localNow(timeZone, now)
  return hour >= morningHour && (!lastRun || localNow(timeZone, lastRun).date !== date)
}

const dayIn = (timeZone: string, now: Date) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone }).format(now)

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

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
    const report = await runSkill(
      "daily_search",
      {},
      { unattended: true, taskId: task.id },
    ).finally(learnSoon)
    if (report.kind !== "daily_search")
      throw new Error("The daily search returned the wrong result.")
    await query("update tasks set state = 'done', finished_at = now() where id = $1", [task.id])
    const fresh = report.searches.reduce((sum, search) => sum + search.fresh, 0)
    const reviewed = report.searches.flatMap((search) => search.reviewed)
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
