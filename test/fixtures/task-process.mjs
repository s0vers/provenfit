// The other process in test/schedule.test.mjs, standing in for the worker. It starts a task that runs until it is
// cancelled, prints the start's result as one JSON line, then prints how the task ended.
const { readTask, startTask, untilSettled } = await import("@/lib/tasks")

const started = await startTask(
  "test-process",
  { subject: process.argv[2], budgetMs: 60_000 },
  (task) =>
    new Promise((_, reject) =>
      task.signal.addEventListener("abort", () => reject(task.signal.reason))
    )
)
console.log(JSON.stringify(started))
// The task's own timers are unref'd, as in the web app; the worker's beat keeps its process alive, and this one here.
const alive = setInterval(() => {}, 1_000)
await untilSettled(started.taskId)
console.log(JSON.stringify({ ended: (await readTask(started.taskId)).status }))
clearInterval(alive)
