import { refreshBoards } from "@/lib/jobs/boards/refresh"
import { checkPostingPages } from "@/lib/jobs/posting-page"

import { runDailyIfDue } from "./daily"

const minute = 60_000
const boardsEvery = 6 * 60 * minute
const boardsBudget = 20 * minute
const pagesEvery = 24 * 60 * minute

export function startSchedule() {
  let dailyRunning = false
  let boardsRunning = false
  let boardsNext = Date.now()
  let pagesRunning = false
  let pagesNext = Date.now()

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
    if (!pagesRunning && Date.now() >= pagesNext) {
      pagesRunning = true
      pagesNext = Date.now() + pagesEvery
      void checkPostingPages()
        .then(
          (read) =>
            console.log(
              `Feed postings: ${read.checked} read, ${read.closed} closed, ${read.failed} failed`,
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
