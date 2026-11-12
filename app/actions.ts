"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { checkProvider, reasonFor } from "@/lib/ai/check"
import { setStage } from "@/lib/applications"
import { stages } from "@/lib/applications/stages"
import { criteria, deleteSearch, findSearch, saveSearch, setSearchDaily } from "@/lib/jobs/searches"
import { documentText, UnreadableDocument } from "@/lib/knowledge/document"
import { addFact, changeFact, removeFact } from "@/lib/knowledge/facts"
import { rankAllSearches } from "@/lib/jobs/matches"
import {
  decideLearning,
  deleteLearning,
  editLearning,
  setLearningEnabled,
} from "@/lib/learning/learnings"
import { afterFactRetired, afterFactsChanged, answerQuestion } from "@/lib/learning/questions"
import { clearSetting, getSetting, setSetting } from "@/lib/settings"
import { runSkill } from "@/lib/skills"
import { addMessage, generalThread } from "@/lib/threads"
import { reply } from "@/lib/threads/reply"
import { callTool } from "@/lib/tools"
import { runningTask, startTask, stopTask } from "@/lib/worker/tasks"

export type FormState = { error?: string; saved?: boolean }

const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim()

const providerForm = z.object({
  provider: z.enum(["anthropic", "openai", "google", "openai-compatible"]),
  apiKey: z.string(),
  baseUrl: z.union([z.literal(""), z.url()]),
  model: z.string(),
})

/** Checks the provider with one real call, and saves it only when that call is answered. */
export async function saveProvider(_: FormState, form: FormData): Promise<FormState> {
  const parsed = providerForm.safeParse({
    provider: text(form, "provider"),
    apiKey: text(form, "apiKey"),
    baseUrl: text(form, "baseUrl"),
    model: text(form, "model"),
  })
  if (!parsed.success) return { error: "The server address is not a link." }
  const { provider, baseUrl, model } = parsed.data
  const local = provider === "openai-compatible"
  // A key left blank keeps the one already saved, since the browser is never sent it to fill the field.
  const apiKey = parsed.data.apiKey || (await getSetting("apiKey"))
  // A local server serves one model, so it stands in for all three tiers.
  const models = local && model ? { smart: model, mid: model, fast: model } : null

  const checked = await checkProvider({
    provider,
    apiKey,
    baseUrl: local ? baseUrl || null : null,
    models,
  })
  if (!checked.ok) return { error: checked.reason }

  await setSetting("provider", provider)
  if (apiKey) await setSetting("apiKey", apiKey)
  else await clearSetting("apiKey")
  if (local && baseUrl) await setSetting("baseUrl", baseUrl)
  else await clearSetting("baseUrl")
  if (models) await setSetting("models", models)
  else await clearSetting("models")
  revalidatePath("/", "layout")
  return { saved: true }
}

const budgetForm = z.object({
  dailyBudgetUsd: z.coerce.number().positive(),
  timeZone: z.string().min(1),
})

export async function saveBudget(_: FormState, form: FormData): Promise<FormState> {
  const parsed = budgetForm.safeParse({
    dailyBudgetUsd: text(form, "dailyBudgetUsd"),
    timeZone: text(form, "timeZone"),
  })
  if (!parsed.success) return { error: "The budget must be more than zero." }
  try {
    await setSetting("dailyBudgetUsd", parsed.data.dailyBudgetUsd)
    await setSetting("timeZone", parsed.data.timeZone)
  } catch {
    return { error: "That time zone is not known." }
  }
  revalidatePath("/", "layout")
  return { saved: true }
}

/** What sending something into the conversation answers with: the task now working on it, or why not. */
export type Sent = { taskId?: string; error?: string }

const busy = "Provenfit is still working on the last message."

/**
 * Adds the user's message to the general conversation and starts the agent's answer as a task. It returns as
 * soon as the task has started; the conversation follows the task from there.
 */
export async function sendMessage(_: Sent, form: FormData): Promise<Sent> {
  const message = text(form, "text")
  if (!message) return {}
  const thread = await generalThread()
  if (await runningTask(thread)) return { error: busy }
  await addMessage(thread, "user", message)
  const taskId = await startTask("reply", thread, (task) => reply(thread, task), reasonFor)
  revalidatePath("/")
  return { taskId }
}

/** Answers the conversation as it stands again, after a reply failed. Nothing new is added to it first. */
export async function retryReply(): Promise<Sent> {
  const thread = await generalThread()
  if (await runningTask(thread)) return { error: busy }
  const taskId = await startTask("reply", thread, (task) => reply(thread, task), reasonFor)
  return { taskId }
}

/** Reads an uploaded document and starts a task that saves its facts and shows them in the conversation. */
export async function uploadDocument(_: Sent, form: FormData): Promise<Sent> {
  const file = form.get("file")
  if (!(file instanceof File) || !file.size) return {}
  const thread = await generalThread()
  if (await runningTask(thread)) return { error: busy }
  await addMessage(thread, "user", `Uploaded ${file.name}`)
  revalidatePath("/")
  let content: string
  try {
    content = await documentText(file)
  } catch (error) {
    return { error: error instanceof UnreadableDocument ? error.message : reasonFor(error) }
  }
  const taskId = await startTask(
    "import",
    thread,
    async (task) => {
      task.step("import_document")
      const result = await runSkill(
        "import_document",
        { name: file.name, text: content, origin: "upload" },
        { unattended: false, taskId: task.id, signal: task.signal },
      )
      await addMessage(thread, "agent", "", result)
    },
    reasonFor,
  )
  return { taskId }
}

/** Stops the task working on the conversation. What it already saved stays. */
export async function stopWork(taskId: string) {
  stopTask(z.uuid().parse(taskId))
}

// What the user has taught changes the order of every list, so each of these ranks again. Ranking is free.
async function learningsChanged() {
  await rankAllSearches()
  revalidatePath("/", "layout")
}

/** Accepts or declines a proposed learning. Until it is accepted it affects nothing. */
export async function decideProposal(id: string, approve: boolean) {
  await decideLearning(z.uuid().parse(id), approve)
  await learningsChanged()
}

export async function switchLearning(id: string, enabled: boolean) {
  await setLearningEnabled(z.uuid().parse(id), enabled)
  await learningsChanged()
}

export async function removeLearning(id: string) {
  await deleteLearning(z.uuid().parse(id))
  await learningsChanged()
}

export async function changeLearning(id: string, form: FormData) {
  const statement = text(form, "statement")
  const terms = text(form, "terms")
    .split(",")
    .map((term) => term.trim().toLowerCase())
    .filter(Boolean)
  if (!statement || !terms.length) return
  await editLearning(z.uuid().parse(id), statement, [...new Set(terms)])
  await learningsChanged()
}

/** Answers a gap question. A yes becomes a fact, and everything is ranked again. */
export async function answerGap(id: string, yes: boolean) {
  await answerQuestion(z.uuid().parse(id), yes)
  revalidatePath("/", "layout")
}

/**
 * Saves the ntfy topic and sends one notification to it, so the user sees at once that it reaches them. An
 * empty address switches notifications off.
 */
export async function saveNotifications(_: FormState, form: FormData): Promise<FormState> {
  const address = text(form, "pushUrl")
  if (!address) {
    await clearSetting("pushUrl")
    revalidatePath("/settings")
    return { saved: true }
  }
  try {
    await setSetting("pushUrl", address)
  } catch {
    return { error: "That is not a web address." }
  }
  revalidatePath("/settings")
  const { sent } = await callTool("notify", {
    title: "Provenfit",
    message: "Notifications are set up.",
  })
  return sent ? { saved: true } : { error: "Saved, but the test notification was not accepted." }
}

/** Moves an application to the stage chosen on the Applications page. */
export async function moveApplication(search: string, jobId: string, form: FormData) {
  const stage = z.enum(stages).safeParse(text(form, "stage"))
  const found = await findSearch(search)
  if (!stage.success || !found) return
  await setStage(found.id, z.uuid().parse(jobId), stage.data)
  revalidatePath("/", "layout")
}

const factText = z.string().min(1).max(600)

/** Adds a statement the user typed on the Profile page to their facts. */
export async function addProfileFact(form: FormData) {
  const fact = factText.safeParse(text(form, "text"))
  if (!fact.success) return
  const { duplicate } = await addFact(fact.data)
  if (!duplicate) await afterFactsChanged()
  revalidatePath("/", "layout")
}

/** Rewords a fact. What cited the old wording is marked stale, and the new wording may prove something open. */
export async function changeProfileFact(id: string, form: FormData) {
  const fact = factText.safeParse(text(form, "text"))
  if (!fact.success || !(await changeFact(z.uuid().parse(id), fact.data))) return
  await afterFactRetired(id)
  await afterFactsChanged()
  revalidatePath("/", "layout")
}

export async function removeProfileFact(id: string) {
  if (!(await removeFact(z.uuid().parse(id)))) return
  await afterFactRetired(id)
  await rankAllSearches()
  revalidatePath("/", "layout")
}

const listed = (value: string) =>
  value
    .split(/[,\n]/)
    .map((one) => one.trim())
    .filter(Boolean)

/** Saves the contact details that go on written documents. A field left empty is cleared. */
export async function saveContact(form: FormData) {
  const filled = (name: string) => text(form, name) || undefined
  await setSetting("contact", {
    name: filled("name"),
    email: filled("email"),
    phone: filled("phone"),
    address: filled("address"),
    links: listed(text(form, "links")),
  })
  revalidatePath("/profile")
}

/** Makes a search, or replaces the titles, country and boards of the one with that name. */
export async function saveSearchForm(form: FormData) {
  const name = z.string().min(1).max(60).safeParse(text(form, "name"))
  const wanted = criteria.safeParse({
    titles: listed(text(form, "titles")),
    sources: form.getAll("sources"),
    country: text(form, "country") || undefined,
  })
  if (!name.success || !wanted.success) return
  await saveSearch(name.data, wanted.data)
  revalidatePath("/", "layout")
}

export async function switchSearchDaily(id: string, daily: boolean) {
  await setSearchDaily(z.uuid().parse(id), daily)
  revalidatePath("/searches")
}

export async function removeSearch(id: string) {
  await deleteSearch(z.uuid().parse(id))
  revalidatePath("/", "layout")
}
