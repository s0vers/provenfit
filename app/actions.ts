"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"

import { checkProvider, reasonFor } from "@/lib/ai/check"
import { setStage } from "@/lib/applications"
import { stages } from "@/lib/applications/stages"
import { findSearch } from "@/lib/jobs/searches"
import { documentText, UnreadableDocument } from "@/lib/knowledge/document"
import { rankAllSearches } from "@/lib/jobs/matches"
import {
  decideLearning,
  deleteLearning,
  editLearning,
  setLearningEnabled,
} from "@/lib/learning/learnings"
import { answerQuestion } from "@/lib/learning/questions"
import { clearSetting, getSetting, setSetting } from "@/lib/settings"
import { runSkill } from "@/lib/skills"
import { addMessage, generalThread } from "@/lib/threads"
import { reply } from "@/lib/threads/reply"
import { callTool } from "@/lib/tools"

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

/** Adds the user's message to the general conversation and the agent's answer after it. */
export async function sendMessage(_: { error?: string }, form: FormData) {
  const message = text(form, "text")
  if (!message) return {}
  try {
    await reply(await generalThread(), message)
    return {}
  } catch (error) {
    return { error: reasonFor(error) }
  } finally {
    revalidatePath("/")
  }
}

/** Reads an uploaded document, saves its facts, and shows what was saved in the general conversation. */
export async function uploadDocument(_: { error?: string }, form: FormData) {
  const file = form.get("file")
  if (!(file instanceof File) || !file.size) return {}
  const thread = await generalThread()
  await addMessage(thread, "user", `Uploaded ${file.name}`)
  try {
    const content = await documentText(file)
    const result = await runSkill(
      "import_document",
      { name: file.name, text: content, origin: "upload" },
      { unattended: false },
    )
    await addMessage(thread, "agent", "", result)
    return {}
  } catch (error) {
    return { error: error instanceof UnreadableDocument ? error.message : reasonFor(error) }
  } finally {
    revalidatePath("/")
  }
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
