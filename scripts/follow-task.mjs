// Follows a task the server started, for scripts that drive it over HTTP: reads the { taskId } a route answers
// with, then the task's NDJSON events to the terminal one. A failed or cancelled task throws its own message,
// so a missing model key stops the script at the first step that needs one.

/** Every event of the task the response started, and its result. Throws when the route refused or the task did not finish. */
export async function followTask(base, response) {
  const body = await response.json().catch(() => ({}))
  if (!body.taskId) throw new Error(body.error ?? `The server answered ${response.status} without a task.`)
  if (response.status === 409) throw new Error(`Another task is already running on this (${body.taskId}). Wait for it to end and try again.`)
  const events = await taskEvents(base, body.taskId)
  const end = events.at(-1)
  if (end?.type === "done") return { taskId: body.taskId, events, result: end.result }
  if (end?.type === "failed") throw new Error(`Task ${body.taskId} failed${end.step ? ` at ${end.step}` : ""}: ${end.message}`)
  if (end?.type === "cancelled") throw new Error(`Task ${body.taskId} was cancelled${end.message ? `: ${end.message}` : "."}`)
  throw new Error(`The events of task ${body.taskId} ended without a terminal event.`)
}

/** The task's events in order, pings left out. The stream closes after the terminal event. */
export async function taskEvents(base, taskId) {
  const response = await fetch(`${base}/api/tasks/${taskId}/events`)
  if (!response.ok) throw new Error(`Could not read task ${taskId}: ${response.status} ${await response.text()}`)
  return (await response.text())
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line))
    .filter((event) => event.type !== "ping")
}
