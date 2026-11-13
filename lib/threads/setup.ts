import { listSearches } from "@/lib/jobs/searches"
import { listFacts } from "@/lib/knowledge/facts"
import { getSetting, type SetupStep } from "@/lib/settings"

import { addMessage, messagesIn } from "./index"

/** What the agent says once a model is connected, before anything has been said. It costs no model call. */
const welcome = `You're connected.

To start, attach your resume with the paperclip below, or tell me about your work in your own words. A GitHub username works too.`

/** Opens an empty conversation with the agent's first message, so a new user is asked for something to do. */
export async function welcomeOnce(threadId: string) {
  if (!(await messagesIn(threadId, 1)).length) await addMessage(threadId, "agent", welcome)
}

// What the agent is told about each step that is still open: why it matters and how to finish it.
const asks: Record<SetupStep, string> = {
  background:
    "nothing is known about them yet. Ask them to attach a resume with the paperclip, to tell you about their work, or to give a GitHub username.",
  search:
    "they have no search. Ask what jobs they want: the titles, and a country unless they want remote work. Then call find_jobs and pick_jobs.",
  budget:
    "there is no daily budget, so nothing runs on its own. Say that with a budget you search and review new jobs every morning, and ask how many dollars a day you may spend; a dollar or two is usual. Then call save_settings with dailyBudgetUsd.",
  notifications:
    "optional. Ask whether they want a notification on their phone when the morning report is ready. It needs the free ntfy app and a topic address such as https://ntfy.sh/a-name-only-they-know. Then call save_settings with pushUrl.",
}

/** The steps of getting started that are neither done nor turned down, in the order they are asked. */
export async function openSetup(): Promise<SetupStep[]> {
  const [facts, searches, budget, push, skipped] = await Promise.all([
    listFacts(),
    listSearches(),
    getSetting("dailyBudgetUsd"),
    getSetting("pushUrl"),
    getSetting("setupSkipped"),
  ])
  const done: Record<SetupStep, boolean> = {
    background: facts.length > 0,
    search: searches.length > 0,
    budget: budget !== null,
    notifications: push !== null,
  }
  return (Object.keys(asks) as SetupStep[]).filter(
    (step) => !done[step] && !skipped?.includes(step),
  )
}

/**
 * What the model is told while a new user is still getting started, or nothing once every step is done or
 * turned down. It is worked out from what is stored, so the user can do the steps in any order, in the
 * conversation or on the pages, and is never asked for what they already gave.
 */
export async function setupNote() {
  const open = await openSetup()
  if (!open.length) return ""
  return `Getting started: the user is new, and the steps below are still open, in order. After doing what they
asked, bring up the first open step in a sentence or two, one step at a time, and never ask for one twice.
When they say no or later to a step, call save_settings with it in "skipped" and go on to the next.
${open.map((step) => `- ${step}: ${asks[step]}`).join("\n")}`
}
