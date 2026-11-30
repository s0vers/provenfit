import { connectProvider } from "@/lib/ai/check"
import {
  fewWordsBeside,
  hideKeys,
  providerIn,
  providerLabels,
  savedKeyLength,
  shortened,
} from "@/lib/ai/connect"
import { gatewayChoice } from "@/lib/ai/gateway"
import type { ProviderChoice } from "@/lib/ai/provider"
import { keepGithubToken } from "@/lib/github/token"
import { listSearches } from "@/lib/jobs/searches"
import { listFacts, shortenKeyInFacts } from "@/lib/knowledge/facts"
import { clearSetting, getSetting, setSetting, type SetupStep } from "@/lib/settings"

import { addMessage, markOffer, shortenKeyInThreads } from "./index"

const opening = `I'm Provenfit. I find jobs that fit you, show the proof from your own background, and write the applications.

I run on this computer and think with an AI model you choose. To connect one, paste an API key from Anthropic, OpenAI or Google here. I keep it on this computer and shorten it in this conversation.

For a model running on your own computer, send its address and the model's name instead. For a gateway, send its address and your key.`

const askAgain =
  "I can't answer until a model is connected. Paste an API key from Anthropic, OpenAI or Google, or send the address and model name of a model on your computer."

const toStart = `

To start, attach your resume with the paperclip below, or tell me about your work in your own words. A GitHub username works too.`

const connected = (
  provider: NonNullable<ProviderChoice["provider"]>,
  through = "",
  starting = true,
) => `You're connected to ${providerLabels[provider]}.${through}${starting ? toStart : ""}`

export async function greeting() {
  const provider = await getSetting("provider")
  if (!provider) return opening
  return (await openSetup()).includes("background") ? connected(provider) : null
}

async function forgetReplaced(before: string | null, now: string | null) {
  if (!before || before === now || before.length < savedKeyLength) return
  await shortenKeyInThreads(before, shortened(before))
  await shortenKeyInFacts(before, shortened(before))
}

export async function connectReplacing(choice: ProviderChoice) {
  const before = await getSetting("apiKey")
  const answered = await connectProvider(choice)
  if (answered.ok) await forgetReplaced(before, choice.apiKey)
  return answered
}

export async function keepPastedToken(words: string) {
  const before = await getSetting("githubToken")
  const kept = await keepGithubToken(words)
  if (kept.token === "saved") await forgetReplaced(before, await getSetting("githubToken"))
  return kept
}

type Found = Exclude<ReturnType<typeof providerIn>, null>
type Gateway = Extract<Found, { gateway: unknown }>["gateway"]

export async function connectFromMessage(threadId: string, text: string, { ask = false } = {}) {
  await addMessage(threadId, "user", hideKeys(text))
  const found = providerIn(text)
  if (!found) return addMessage(threadId, "agent", askAgain)
  if ("gateway" in found && (ask || !fewWordsBeside(text, found.gateway.apiKey)))
    return offerGateway(threadId, found.gateway)
  return connectFound(threadId, found)
}

async function connectFound(threadId: string, found: Found) {
  const say = (words: string) => addMessage(threadId, "agent", words)
  const reached = "gateway" in found ? await gatewayChoice(found.gateway) : found
  if ("missing" in reached) return say(reached.missing)
  const { choice } = reached
  const answered = await connectReplacing(choice)
  if (!answered.ok) {
    const tried = choice.baseUrl && answered.tried ? ` I tried ${answered.tried}.` : ""
    return say(`${answered.reason}${tried} Check it and send it again.`)
  }
  const through =
    choice.provider === "anthropic" && choice.baseUrl && choice.models
      ? ` I'll use ${[...new Set(Object.values(choice.models))].join(", ")} through ${new URL(choice.baseUrl).host}.`
      : ""
  const starting = (await openSetup()).includes("background")
  return say(connected(choice.provider!, through, starting))
}

async function offerGateway(threadId: string, gateway: Gateway) {
  const before = await getSetting("modelOffer")
  if (before) await markOffer(before.thread, before.id, "declined")
  const id = crypto.randomUUID()
  await setSetting("offeredKey", gateway.apiKey)
  await setSetting("modelOffer", {
    id,
    thread: threadId,
    baseUrl: gateway.baseUrl,
    model: gateway.model,
  })
  const host = new URL(gateway.baseUrl).host
  return addMessage(threadId, "agent", "", {
    kind: "connect_model",
    offer: id,
    host,
    state: "waiting",
  })
}

export async function answerOffer(threadId: string, offerId: string, connect: boolean) {
  const [offer, apiKey] = await Promise.all([getSetting("modelOffer"), getSetting("offeredKey")])
  if (!offer || !apiKey || offer.id !== offerId || offer.thread !== threadId) return false
  await clearSetting("modelOffer")
  await clearSetting("offeredKey")
  await markOffer(threadId, offerId, connect ? "tried" : "declined")
  if (connect)
    await connectFound(threadId, {
      gateway: { baseUrl: offer.baseUrl, apiKey, model: offer.model },
    })
  return true
}

const asks: Record<SetupStep, string> = {
  background:
    "nothing is known about them yet. Ask them to attach a resume with the paperclip, to tell you about their work, or to give a GitHub username.",
  place:
    "nothing says where they can work, so jobs they cannot apply to are listed and reviewed too. Ask, in one message, which city and country they live in, and which of these they can take: remote jobs open to anywhere, remote jobs open to their region (such as Asia or APAC), onsite or hybrid jobs in their country, and jobs abroad that sponsor a visa or help with relocation. Then call save_settings with workPlace.",
  search:
    "they have no search. Do not ask them to type job titles: call propose_search with the titles their facts support, and say in a sentence that they can edit the list. Once they confirm it, call find_jobs and pick_jobs.",
  budget:
    "there is no daily budget, so you find and rank new jobs every morning but review none. Say that with a budget you also review the best of them, and ask how many dollars a day you may spend; a dollar or two is usual. Then call save_settings with dailyBudgetUsd.",
  notifications:
    "optional. Ask whether they want a notification on their phone when the morning report is ready. It needs the free ntfy app and a topic address such as https://ntfy.sh/a-name-only-they-know. Then call save_settings with pushUrl.",
}

export async function openSetup(): Promise<SetupStep[]> {
  const [facts, searches, budget, push, skipped, place] = await Promise.all([
    listFacts(),
    listSearches(),
    getSetting("dailyBudgetUsd"),
    getSetting("pushUrl"),
    getSetting("setupSkipped"),
    getSetting("workPlace"),
  ])
  const done: Record<SetupStep, boolean> = {
    background: facts.length > 0,
    place: place !== null,
    search: searches.length > 0,
    budget: budget !== null,
    notifications: push !== null,
  }
  return (Object.keys(asks) as SetupStep[]).filter(
    (step) => !done[step] && !skipped?.includes(step),
  )
}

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

export async function linksNote() {
  const links = (await getSetting("contact"))?.links ?? []
  if (!links.length) return ""
  const rows = links.map(
    (link) =>
      `${link.url} (${kindNames[link.kind]}, ${link.onResume ? "on" : "not on"} the resume)`,
  )
  return `The user's links: ${rows.join("; ")}.`
}

export async function setupNote(): Promise<{ note: string; raising: SetupStep | null }> {
  const open = await openSetup()
  if (!open.length) return { note: "", raising: null }
  const raised = (await getSetting("setupRaised")) ?? []
  const next = open.find((step) => !raised.includes(step))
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

export async function stepRaised(step: SetupStep) {
  const raised = (await getSetting("setupRaised")) ?? []
  if (!raised.includes(step)) await setSetting("setupRaised", [...raised, step])
}
