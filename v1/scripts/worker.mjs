// The background worker. It runs the board refresh and the daily search on their schedules, against the web app's
// database, and fails tasks whose process stopped beating. Set SCHEDULER=worker on the web app so it leaves both
// jobs here; without that, whichever process asks first runs each one.
// Run: npm run worker. --boards=N reads at most N boards per refresh, for a trial run.
// Liveness: it touches os.tmpdir()/provenfit-worker after each database check, which the compose healthcheck reads.
import { writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { parseArgs } from "node:util"

import { query } from "@/lib/db"
import { startSchedules } from "@/lib/schedule"
import { failOrphans } from "@/lib/tasks"

const { values } = parseArgs({ options: { boards: { type: "string" } } })
const boardLimit = values.boards ? Number(values.boards) : undefined
if (boardLimit !== undefined && !(boardLimit > 0))
  throw new Error("--boards takes a positive number.")

const ALIVE = path.join(tmpdir(), "provenfit-worker")
const CHECK_EVERY = 30_000

// The web app reads the orphan rule only for the tasks it serves; here every task is checked on each beat.
async function check() {
  try {
    const failed = await failOrphans()
    if (failed) console.log(`Failed ${failed} task(s) whose process stopped.`)
    await query("select 1")
    await writeFile(ALIVE, new Date().toISOString())
  } catch (error) {
    console.warn(`Worker check failed: ${error.message}`)
  }
}

await check()
const schedules = await startSchedules("worker", { boardLimit })
const beat = setInterval(check, CHECK_EVERY)
console.log(
  `Worker running: board refresh${boardLimit ? ` (at most ${boardLimit} boards)` : ""} and daily search.`
)

// A task running here when the worker stops is failed as an orphan within 45 s, by the next worker or the web app.
async function stop(signal) {
  console.log(`Worker stopping on ${signal}.`)
  clearInterval(beat)
  await Promise.all(schedules.map((s) => s.stop()))
  process.exit(0)
}
process.once("SIGTERM", stop)
process.once("SIGINT", stop)
