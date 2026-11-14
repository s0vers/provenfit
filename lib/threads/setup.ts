import { connectProvider } from "@/lib/ai/check"
import { hideKeys, providerIn, providerLabels } from "@/lib/ai/connect"
import { gatewayChoice } from "@/lib/ai/gateway"
import type { ProviderChoice } from "@/lib/ai/provider"
import { listSearches } from "@/lib/jobs/searches"
import { listFacts } from "@/lib/knowledge/facts"
import { getSetting, setSetting, type SetupStep } from "@/lib/settings"

import { addMessage } from "./index"

// Before a model is connected the agent cannot write, so what it says until then is fixed here.
const opening = `I'm Provenfit. I find jobs that fit you, show the proof from your own background, and write the applications.

I run on this computer and think with an AI model you choose. To connect one, paste an API key from Anthropic, OpenAI or Google here. I keep it on this computer and shorten it in this conversation.

For a model running on your own computer, send its address and the model's name instead. For a gateway, send its address and your key.`

const askAgain =
  "I can't answer until a model is connected. Paste an API key from Anthropic, OpenAI or Google, or send the address and model name of a model on your computer."

const connected = (provider: NonNullable<ProviderChoice["provider"]>, through = "") =>
  `You're connected to ${providerLabels[provider]}.${through}

To start, attach your resume with the paperclip below, or tell me about your work in your own words. A GitHub username works too.`

/**
 * What a new chat opens with, worked out from what is stored and never stored itself: the request for a model
 * until one is connected, then the request for the user's background until they give it or turn it down, then
 * nothing.
 */
export async function greeting() {
  const provider = await getSetting("provider")
  if (!provider) return opening
  return (await openSetup()).includes("background") ? connected(provider) : null
}

/**
 * Answers a message sent before any model is connected. The message is read by rule for a key or a server
 * address, which is tried with one real call and saved when it is answered. The message is stored with the key
 * shortened, so the key is in the settings and nowhere else, and is never part of what a model is sent.
 */
export async function connectFromMessage(threadId: string, text: string) {
  await addMessage(threadId, "user", hideKeys(text))
  const found = providerIn(text)
  const say = (words: string) => addMessage(threadId, "agent", words)
  if (!found) return say(askAgain)
  const reached = "gateway" in found ? await gatewayChoice(found.gateway) : found
  if ("missing" in reached) return say(reached.missing)
  const { choice } = reached
  const answered = await connectProvider(choice)
  if (!answered.ok) {
    // Through a gateway the model was Provenfit's pick, so a failure says which one it was.
    const tried = choice.baseUrl && answered.tried ? ` I tried ${answered.tried}.` : ""
    return say(`${answered.reason}${tried} Check it and send it again.`)
  }
  // Through a gateway the user is told which models were found there, since they did not choose them.
  const through =
    choice.provider === "anthropic" && choice.baseUrl && choice.models
      ? ` I'll use ${[...new Set(Object.values(choice.models))].join(", ")} through ${new URL(choice.baseUrl).host}.`
      : ""
  return say(connected(choice.provider!, through))
}

// What the agent is told about each step that is still open: why it matters and how to finish it.
const asks: Record<SetupStep, string> = {
  background:
    "nothing is known about them yet. Ask them to attach a resume with the paperclip, to tell you about their work, or to give a GitHub username.",
  search:
    "they have no search. Do not ask them to type job titles: call propose_search with the titles their facts support, and say in a sentence that they can edit the list. Once they confirm it, call find_jobs and pick_jobs.",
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
 * Whether GitHub is connected, said to the model on every turn so it knows what import_github can read and
 * how the user can give it more. The token itself is never part of this.
 */
export async function githubNote() {
  const login = await getSetting("githubLogin")
  return login
    ? `GitHub: connected as ${login}. import_github with username ${login} reads their private repositories too.`
    : `GitHub: not connected, so import_github reads public repositories only. To include private ones, call
connect_github: it shows the user a code to enter on GitHub, where they pick the repositories Provenfit may
read. A user who would sooner paste a personal access token here can; it is kept on this computer, shortened in
this conversation, and never sent to a model.`
}

const kindNames = { linkedin: "LinkedIn", github: "GitHub", site: "website" }

/**
 * The user's links, said to the model on every turn so it can name the one the user asks to change with
 * save_settings. Each address reaches the model as a placeholder, like any contact detail, and is put back in
 * what the tool is given.
 */
export async function linksNote() {
  const links = (await getSetting("contact"))?.links ?? []
  if (!links.length) return ""
  const rows = links.map(
    (link) =>
      `${link.url} (${kindNames[link.kind]}, ${link.onResume ? "on" : "not on"} the resume)`,
  )
  return `The user's links: ${rows.join("; ")}.`
}

/**
 * What the model is told while a new user is still getting started, or nothing once every step is done or
 * turned down. It is worked out from what is stored, so the user can do the steps in any order, in the
 * conversation or on the pages, and is never asked for what they already gave. `raising` is the step this
 * note tells the model to bring up, which the caller records with `stepRaised` once the reply is written.
 */
export async function setupNote(): Promise<{ note: string; raising: SetupStep | null }> {
  const open = await openSetup()
  if (!open.length) return { note: "", raising: null }
  const raised = (await getSetting("setupRaised")) ?? []
  const next = open.find((step) => !raised.includes(step))
  // Each step is brought up in one reply and then left alone. A model told only "do not repeat yourself"
  // repeated itself in nearly every reply, so which steps were raised is kept here and not left to it.
  const quiet = open.filter((step) => step !== next)
  const waiting = quiet.length
    ? `\nStill open, and already raised or for later: ${quiet.join(", ")}. Say nothing about these unless the user brings one up; then: ${quiet.map((step) => `${step}: ${asks[step]}`).join(" ")}`
    : ""
  if (!next) return { note: `Getting started.${waiting}`, raising: null }
  return {
    note: `Getting started: the user is new. After doing what they asked, bring up this one step in a sentence or
two, this once. When they say no or later to it, call save_settings with it in "skipped".
- ${next}: ${asks[next]}${waiting}`,
    raising: next,
  }
}

/**
 * Records that a reply brought a step up. It is called when the reply has been written, not when it is asked
 * for: a reply that fails or is stopped said nothing, and the step must come up in the one that follows.
 */
export async function stepRaised(step: SetupStep) {
  const raised = (await getSetting("setupRaised")) ?? []
  if (!raised.includes(step)) await setSetting("setupRaised", [...raised, step])
}
