import { refreshBoards } from "@/lib/jobs/boards/refresh"

import { runDailyIfDue } from "./daily"
import { runPageCheckIfDue } from "./page-check"

const minute = 60_000
const boardsEvery = 6 * 60 * minute
const boardsBudget = 20 * minute

export function startSchedule() {
  let dailyRunning = false
  let boardsRunning = false
  let boardsNext = Date.now()
  let pagesRunning = false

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
    if (!pagesRunning) {
      pagesRunning = true
      void runPageCheckIfDue()
        .then(
          (read) =>
            read &&
            console.log(
              `Feed postings: ${read.checked} checked, ${read.closed} closed, ${read.failed} failed; ${read.trimmed} jobs trimmed`,
            ),
          (error) => console.error("Feed postings:", error),
        )
        .finally(() => (pagesRunning = false))
    }
  }
  setTimeout(() => {
    void tick()
    setInterval(() => void tick(), minute)
  }, minute / 2)
}
