import { refreshBoards } from "@/lib/jobs/boards/refresh"

import { runDailyIfDue } from "./daily"

const minute = 60_000
// A board with jobs is read again after a day, so every six hours keeps a quarter of them moving each time.
const boardsEvery = 6 * 60 * minute
// One round reads for at most this long, so the first read of twelve thousand boards is spread over a few rounds.
const boardsBudget = 20 * minute

/**
 * Starts the work nobody asks for: the daily search once a day, and reading the company boards every six
 * hours. It checks once a minute. Each kind of work runs one at a time and a failure is logged and waits for
 * its next turn, so one bad run never stops the schedule.
 */
export function startSchedule() {
  let dailyRunning = false
  let boardsRunning = false
  let boardsNext = Date.now()

  const tick = async () => {
    if (!dailyRunning) {
      dailyRunning = true
      await runDailyIfDue()
        .catch((error) => console.error("Daily search:", error))
        .finally(() => (dailyRunning = false))
    }
    if (!boardsRunning && Date.now() >= boardsNext) {
      boardsRunning = true
      boardsNext = Date.now() + boardsEvery
      // Not awaited: a round of boards takes minutes and must not hold the daily search back.
      void refreshBoards({ budgetMs: boardsBudget })
        .then(
          (read) =>
            console.log(
              `Company boards: ${read.checked} read, ${read.failed} failed, ${read.postings} postings, ${read.remaining} still due`,
            ),
          (error) => console.error("Company boards:", error),
        )
        .finally(() => (boardsRunning = false))
    }
  }
  // The first check waits for the server to finish starting.
  setTimeout(() => {
    void tick()
    setInterval(() => void tick(), minute)
  }, minute / 2)
}
