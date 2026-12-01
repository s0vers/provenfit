"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { z } from "zod"

import {
  budgetForm,
  check,
  contactForm,
  entryForm,
  factForm,
  jobsForm,
  workPlaceForm,
  learningForm,
  linkForm,
  mergeForm,
  nodeNameForm,
  notifyForm,
  providerForm,
  searchForm,
  spellingsForm,
  type FormState,
} from "@/app/forms"
import { connectedTo, reasonFor, triedAt } from "@/lib/ai/check"
import { replacesProvider } from "@/lib/ai/connect"
import { gatewayChoice } from "@/lib/ai/gateway"
import { setStage } from "@/lib/applications"
import { stages } from "@/lib/applications/stages"
import { jobById, pinJob } from "@/lib/jobs/job"
import { jobCursor, jobFilters, jobRow, listJobs, markJobsSeen } from "@/lib/jobs/list"
import { deleteSearch, saveSearch, setSearchDaily } from "@/lib/jobs/searches"
import { sourceIds } from "@/lib/jobs/sources"
import { documentText, type ReadDocument } from "@/lib/knowledge/document"
import { editEntry, moveFact, setEntryHidden } from "@/lib/knowledge/entries"
import { addFact, changeFact, removeFact } from "@/lib/knowledge/facts"
import {
  addSuggestedSpelling,
  dismissSpelling,
  keyNamed,
  nodeCards,
  mergeNode as mergeOnMap,
  renameNode as renameOnMap,
  setHidden as hideOnMap,
  setSpellings as spellOnMap,
} from "@/lib/knowledge/map"
import { keepJob, saveWorkPlace } from "@/lib/jobs/apply"
import { changeAgeLimit, rankAround, rankJobs } from "@/lib/jobs/matches"
import { rejectJob, withdrawRejection } from "@/lib/learning/feedback"
import { markNotProof, withoutFact } from "@/lib/learning/proof"
import {
  decideLearning,
  deleteLearning,
  editLearning,
  setLearningEnabled,
} from "@/lib/learning/learnings"
import {
  afterFactRetired,
  afterFactsChanged,
  answerQuestion,
  undoAnswer,
} from "@/lib/learning/questions"
import {
  checkGithubSignIn,
  forgetGithub,
  hasChosenRepositories,
  type SignInState,
} from "@/lib/github/app"
import { changeLinks, clearSetting, getSetting, setSetting } from "@/lib/settings"
import {
  githubTarget,
  linkKind,
  linkKinds,
  sameLinkAt,
  shownLink,
  type Link,
  type LinkKind,
} from "@/lib/settings/links"
import { jobName } from "@/components/results/job-path"
import { checkReady, runSkill } from "@/lib/skills"
import { NotReady } from "@/lib/skills/define"
import type { SkillResult } from "@/lib/skills/results"
import {
  addCard,
  addMessage,
  cursor,
  correctReviewCards,
  deleteThread,
  documentUnread,
  dropLastReply,
  moveHeld,
  findThread,
  jobThread,
  messagesIn,
  nameThread,
  newThread,
  renameThread,
  rewindTo,
  toolOutput,
} from "@/lib/threads"
import { carryOn, holdWithFirst, reply } from "@/lib/threads/reply"
import {
  answerOffer,
  connectFromMessage,
  connectReplacing,
  keepPastedToken,
  openSetup,
} from "@/lib/threads/setup"
import { callTool } from "@/lib/tools"
import {
  lastEnd,
  runningTask,
  startTask,
  stopTask,
  turnsSpent,
  type TaskHandle,
} from "@/lib/worker/tasks"
import {
  addedWithState,
  addJobs,
  linksIn,
  stopAdding as stopJobs,
  type Adding,
} from "@/lib/worker/add-jobs"

const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim()

const isTimeZone = (zone: string) => Intl.supportedValuesOf("timeZone").includes(zone)

export async function saveProvider(_: FormState, form: FormData): Promise<FormState> {
  const saved = await getSetting("apiKey")
  const checked = check(providerForm(Boolean(saved)), form)
  if (!checked.ok) return { errors: checked.errors }
  const { provider, baseUrl, model } = checked.values
  const local = provider === "openai-compatible"
  const apiKey = checked.values.apiKey || saved
  const models = local && model ? { smart: model, mid: model, fast: model } : null

  const gateway =
    provider === "anthropic" && baseUrl && apiKey ? await gatewayChoice({ baseUrl, apiKey }) : null
  if (gateway && "missing" in gateway) return { errors: { baseUrl: [gateway.missing] } }
  const choice = gateway?.choice ?? {
    provider,
    apiKey,
    baseUrl: local ? baseUrl || null : null,
    models,
  }
  const answered = await connectReplacing(choice)
  if (!answered.ok) return { error: `${answered.reason}${triedAt(choice, answered.tried)}` }
  revalidatePath("/", "layout")
  return { saved: true, said: connectedTo(choice) }
}

export async function saveJobAgeLimit(_: FormState, form: FormData): Promise<FormState> {
  const checked = check(jobsForm, form)
  if (!checked.ok) return { errors: checked.errors }
  await changeAgeLimit(checked.values.jobAgeLimitDays)
  revalidatePath("/", "layout")
  return { saved: true }
}

export async function saveWhereICanWork(_: FormState, form: FormData): Promise<FormState> {
  const checked = check(workPlaceForm, form)
  if (!checked.ok) return { errors: checked.errors }
  await saveWorkPlace(checked.values)
  revalidatePath("/", "layout")
  return { saved: true }
}

export async function keepListed(jobId: string) {
  const job = jobNamed.parse(jobId)
  await keepJob(job)
  await rankJobs([job])
  await rankAround(job)
  revalidatePath("/", "layout")
}

export async function saveBudget(_: FormState, form: FormData): Promise<FormState> {
  const checked = check(budgetForm, form)
  if (!checked.ok) return { errors: checked.errors }
  await setSetting("dailyBudgetUsd", checked.values.dailyBudgetUsd)
  await setSetting("timeZone", checked.values.timeZone)
  revalidatePath("/", "layout")
  return { saved: true }
}

export type Sent = { chat?: string; taskId?: string; error?: string; waiting?: boolean }

const busy = "Provenfit is still working on the last message."
const connectFirst = "Connect a model first: paste your API key in a message."
const deleted = "That chat was deleted."

const chatId = z.uuid().nullable()

const foreignKeyViolation = "23503"
const chatDeletedMeanwhile = (error: unknown) =>
  (error as { code?: string }).code === foreignKeyViolation

async function startInChat(
  chat: string | null,
  kind: string,
  first: (thread: string) => Promise<true | Sent>,
  work: (thread: string, task: TaskHandle) => Promise<void>,
  reason: (error: unknown) => string,
  title = "",
): Promise<Sent> {
  const found = chat ? await findThread(chat) : null
  if (chat && !found) return { error: deleted }
  if (chat && (await runningTask(chat))) return { error: busy }
  const thread = chat ?? (await newThread("general", title))
  let declined: Sent = { error: busy }
  let taskId: string | null
  try {
    taskId = await startTask(kind, thread, (task) => work(thread, task), reason, {
      first: async () => {
        const said = await first(thread)
        if (said === true) return true
        declined = { chat: thread, ...said }
        return false
      },
    })
  } catch (error) {
    if (!chat) await deleteThread(thread)
    if (chatDeletedMeanwhile(error)) return { error: deleted }
    throw error
  }
  if (taskId && !(found?.title ?? title) && (await getSetting("provider")))
    void nameThread(thread).catch(() => {})
  revalidatePath("/", "layout")
  return taskId ? { chat: thread, taskId } : declined
}

async function say(thread: string, said: string, file?: { name: string; type: string }) {
  const { words, token } = await keepPastedToken(said)
  await addMessage(thread, "user", words, undefined, { file })
  if (token !== "refused") return true
  await addMessage(
    thread,
    "agent",
    "GitHub did not accept that token. Check that it has not expired and can read repositories, then send it again.",
  )
  return {}
}

const userSaid = async (thread: string, words: string) => {
  await addMessage(thread, "user", words)
  return true as const
}

const collapseBlankLines = (message: string) => message.replace(/\n{3,}/g, "\n\n")

export async function sendMessage(chat: string | null, form: FormData): Promise<Sent> {
  const message = collapseBlankLines(text(form, "text"))
  if (!message) return {}
  const into = chatId.parse(chat)
  const provider = await getSetting("provider")
  if (!provider || replacesProvider(message)) {
    if (into && !(await findThread(into))) return { error: deleted }
    if (into && (await runningTask(into))) return { error: busy }
    const zone = z.string().refine(isTimeZone).safeParse(text(form, "timeZone"))
    if (zone.success && !(await getSetting("timeZone"))) await setSetting("timeZone", zone.data)
    const thread = into ?? (await newThread("general", ""))
    await connectFromMessage(thread, message, { ask: Boolean(provider) })
    revalidatePath("/", "layout")
    return { chat: thread }
  }
  return startInChat(
    into,
    "reply",
    (thread) => say(thread, message),
    (thread, task) => reply(thread, task),
    reasonFor,
  )
}

const jobNamed = z.uuid()

const postingPreviewLength = 1200

export type LoadedJob = Awaited<ReturnType<typeof loadJob>>

export async function loadJob(jobId: string) {
  const named = jobNamed.safeParse(jobId)
  if (!named.success) return null
  const found = await jobById(named.data)
  if (!found) return null
  const { job, review, written, stage, pinned, shelf, alsoOn, trimmed } = found
  return {
    title: job.title,
    company: job.company,
    url: job.url,
    description: job.description.slice(0, postingPreviewLength),
    review,
    written,
    stage,
    pinned,
    shelf,
    alsoOn,
    trimmed,
  }
}

const jobsPage = 50

export async function loadJobs(filters: unknown, after: unknown) {
  const wanted = jobFilters.safeParse(filters)
  const from = jobCursor.nullable().safeParse(after)
  if (!wanted.success || !from.success) return { rows: [], next: null }
  return listJobs(wanted.data, from.data, jobsPage)
}

export async function sawJobs(loadedAt: string) {
  const at = z.iso.datetime().safeParse(loadedAt)
  if (at.success) await markJobsSeen(at.data)
}

export async function loadJobRow(jobId: string) {
  const named = jobNamed.safeParse(jobId)
  return named.success ? jobRow(named.data) : null
}

export async function addJob(said: string, agreed = false): Promise<Adding> {
  const asked = z.object({ said: z.string().max(50_000), agreed: z.boolean() }).safeParse({
    said,
    agreed,
  })
  if (!asked.success) return { error: "Paste a link to the posting, or its whole text." }
  const given = linksIn(asked.data.said)
  if (given.kind === "refused") return { error: given.error }
  if (!(await getSetting("provider"))) return { error: connectFirst }
  const answer = await addJobs(given, asked.data.agreed)
  if (answer.taskId || answer.chat) revalidatePath("/", "layout")
  return answer
}

export async function loadAdded(from: unknown) {
  const at = z.int().min(0).safeParse(from)
  return addedWithState(at.success ? at.data : 0)
}

export async function stopAdding() {
  await stopJobs()
}

export async function setPinned(jobId: string, pinned: boolean) {
  await pinJob(jobNamed.parse(jobId), z.boolean().parse(pinned))
  revalidatePath("/", "layout")
}

export async function moveBack(jobId: string) {
  const job = jobNamed.parse(jobId)
  await withdrawRejection(job)
  await rankJobs([job])
  await rankAround(job)
  revalidatePath("/", "layout")
}

const jobActions = {
  review: { skill: "review_job", words: "Review" },
  review_again: { skill: "review_job", words: "Review again", input: { again: true } },
  resume: { skill: "build_resume", words: "Write a resume for" },
  cover_letter: { skill: "write_cover_letter", words: "Write a cover letter for" },
  cv: { skill: "build_cv", words: "Write a CV for" },
  ats: { skill: "ats_check", words: "Run the ATS check on my resume for" },
  prep: { skill: "interview_prep", words: "Prepare me for an interview for" },
  applied: { skill: "track_application", words: "I applied to", input: { stage: "applied" } },
} as const
export type JobAction = keyof typeof jobActions

export async function doWithJob(
  chat: string | null,
  action: JobAction,
  jobId: string,
): Promise<Sent> {
  const asked = z
    .object({
      chat: chatId,
      action: z.enum(Object.keys(jobActions) as [JobAction, ...JobAction[]]),
      jobId: jobNamed,
    })
    .safeParse({ chat, action, jobId })
  if (!asked.success) return { error: "That job could not be found." }
  const chosen = jobActions[asked.data.action]
  jobId = asked.data.jobId
  if (!(await getSetting("provider"))) return { error: connectFirst }
  const found = await jobById(jobId)
  if (!found) return { error: "That job could not be found." }
  jobId = found.job.id
  const { title, company } = found.job
  const into = asked.data.chat ?? (await jobThread(jobId))
  if (!into) return { error: "That job could not be found." }
  if (!asked.data.chat && (await runningTask(into))) return { chat: into, error: busy }
  const given = { jobId, ...("input" in chosen ? chosen.input : {}) }
  const words = `${chosen.words} ${jobName(title, company)}.`
  const unready = await checkReady(chosen.skill, given).then(
    () => null,
    (error: unknown) => {
      if (error instanceof NotReady) return error
      throw error
    },
  )
  if (unready)
    return startInChat(
      into,
      "skill",
      async (thread) => {
        await userSaid(thread, words)
        await holdWithFirst(thread, chosen.skill, given, unready)
        return { waiting: true }
      },
      async () => {},
      reasonFor,
    )
  return startInChat(
    into,
    "skill",
    (thread) => userSaid(thread, words),
    (thread, task) => runPressed(thread, task, chosen.skill, given, title),
    reasonFor,
  )
}

async function runPressed(
  thread: string,
  task: TaskHandle,
  name: string,
  input: Record<string, unknown>,
  detail?: string,
) {
  task.step(name, detail)
  let result
  try {
    result = await runSkill(name, input, {
      unattended: false,
      taskId: task.id,
      signal: task.signal,
      progress: (now) => task.step(name, now),
    })
  } catch (error) {
    await addMessage(thread, "agent", "", undefined, {
      tool: {
        name,
        input,
        output: task.signal.aborted ? "Stopped" : reasonFor(error),
        failed: true,
      },
    })
    throw error
  }
  await addCard(thread, name, input, result)
}

async function pressAgain(chat: string): Promise<Sent | null> {
  if (!(await lastEnd(chat))?.pressed) return null
  const turn = await messagesIn(chat, 10)
  const step = turn
    .slice(turn.findLastIndex((message) => message.role === "user") + 1)
    .find((message) => message.tool?.failed && !message.result)?.tool
  if (!step) return null
  return startInChat(
    chat,
    "skill",
    async (thread) => {
      await dropLastReply(thread)
      return true
    },
    (thread, task) => runPressed(thread, task, step.name, step.input as Record<string, unknown>),
    reasonFor,
  )
}

export async function discuss(jobId: string): Promise<Sent> {
  const named = jobNamed.safeParse(jobId)
  const chat = named.success ? await jobThread(named.data) : null
  if (!chat) return { error: "That job could not be found." }
  revalidatePath("/", "layout")
  return { chat }
}

export async function sayInJobChat(jobId: string, said: string): Promise<Sent> {
  const named = jobNamed.safeParse(jobId)
  const words = z.string().trim().min(1).max(50_000).safeParse(said)
  if (!named.success || !words.success) return { error: "That job could not be found." }
  if (!(await getSetting("provider"))) return { error: connectFirst }
  const chat = await jobThread(named.data)
  if (!chat) return { error: "That job could not be found." }
  if (await runningTask(chat)) return { chat, error: busy }
  return startInChat(
    chat,
    "reply",
    (thread) => say(thread, words.data),
    (thread, task) => reply(thread, task),
    reasonFor,
  )
}

export async function notAFit(jobId: string) {
  const job = jobNamed.parse(jobId)
  await rejectJob(job, null)
  await rankAround(job)
  revalidatePath("/", "layout")
}

export async function markApplied(jobId: string) {
  await setStage(jobNamed.parse(jobId), "applied")
  revalidatePath("/", "layout")
}

export async function disconnectGithub() {
  await forgetGithub()
  revalidatePath("/", "layout")
}

export async function startGithub(): Promise<SkillResult | { error: string }> {
  try {
    return await runSkill("connect_github", {}, { unattended: false })
  } catch (error) {
    return { error: reasonFor(error) }
  }
}

export async function connectGithubInChat(chat: string | null): Promise<Sent> {
  return startInChat(
    chatId.parse(chat),
    "skill",
    (thread) => userSaid(thread, "Connect GitHub"),
    (thread, task) => runPressed(thread, task, "connect_github", {}),
    reasonFor,
  )
}

export async function checkGithub(userCode: string): Promise<SignInState> {
  const code = z.string().min(1).max(20).safeParse(userCode)
  if (!code.success) return { state: "over", login: null }
  try {
    const now = await checkGithubSignIn(code.data)
    if (now.state === "connected") revalidatePath("/", "layout")
    return now
  } catch {
    return { state: "waiting", interval: 5 }
  }
}

export async function githubRepositoriesChosen() {
  const token = await getSetting("githubToken")
  return token !== null && (await hasChosenRepositories(token))
}

export async function importMyGithub(chat: string | null): Promise<Sent> {
  const into = chatId.parse(chat)
  const username = await getSetting("githubLogin")
  if (!username) return { error: "GitHub is not connected." }
  if (!(await getSetting("provider"))) return { error: connectFirst }
  return startInChat(
    into,
    "skill",
    (thread) => userSaid(thread, "Read my GitHub repositories."),
    (thread, task) =>
      runPressed(thread, task, "import_github", { username }, `github.com/${username}`),
    reasonFor,
  )
}

export async function earlierMessages(chat: string, before: unknown) {
  const id = z.uuid().safeParse(chat)
  const from = cursor.safeParse(before)
  if (!id.success || !from.success) return null
  const page = await messagesIn(id.data, { before: from.data })
  const spent = await turnsSpent(id.data, { from: page.earlier?.at ?? null, until: from.data.at })
  return { ...page, spent }
}

export async function toolOutputOf(chat: string, message: string) {
  const ids = z.tuple([z.uuid(), z.uuid()]).safeParse([chat, message])
  return ids.success ? toolOutput(...ids.data) : undefined
}

export async function editMessage(chat: string, id: string, form: FormData): Promise<Sent> {
  const message = text(form, "text")
  if (!message) return {}
  const into = z.uuid().parse(chat)
  const source = z.uuid().parse(id)
  if (replacesProvider(message)) {
    if (!(await findThread(into))) return { error: deleted }
    if (await runningTask(into)) return { error: busy }
    if (!(await rewindTo(into, source))) return { error: "That message is gone." }
    await connectFromMessage(into, message, { ask: Boolean(await getSetting("provider")) })
    revalidatePath("/", "layout")
    return { chat: into }
  }
  if (!(await getSetting("provider"))) return { error: connectFirst }
  return startInChat(
    into,
    "reply",
    async (thread) =>
      (await rewindTo(thread, source)) ? say(thread, message) : { error: "That message is gone." },
    (thread, task) => reply(thread, task),
    reasonFor,
  )
}

const offerGone = "That is no longer waiting. Send the key again."

async function answerConnect(chat: string, offer: string, connect: boolean): Promise<Sent> {
  const [into, offerId] = z.tuple([z.uuid(), z.uuid()]).parse([chat, offer])
  if (!(await findThread(into))) return { error: deleted }
  if (await runningTask(into)) return { error: busy }
  if (!(await answerOffer(into, offerId, connect))) return { error: offerGone }
  revalidatePath("/", "layout")
  return { chat: into }
}

export async function connectOffered(chat: string, offer: string) {
  return answerConnect(chat, offer, true)
}

export async function declineOffered(chat: string, offer: string) {
  return answerConnect(chat, offer, false)
}

export async function retryReply(chat: string): Promise<Sent> {
  const into = z.uuid().parse(chat)
  if (!(await getSetting("provider"))) return { error: connectFirst }
  if (await documentUnread(into))
    return { error: "That document was not read. Attach it and send it again." }
  const pressed = await pressAgain(into)
  if (pressed) return pressed
  return startInChat(
    into,
    "reply",
    async (thread) => {
      await dropLastReply(thread)
      return true
    },
    (thread, task) => reply(thread, task),
    reasonFor,
  )
}

export async function retryFromHere(chat: string): Promise<Sent> {
  const into = z.uuid().parse(chat)
  if (!(await getSetting("provider"))) return { error: connectFirst }
  if (await documentUnread(into))
    return { error: "That document was not read. Attach it and send it again." }
  const pressed = await pressAgain(into)
  if (pressed) return pressed
  return startInChat(
    into,
    "reply",
    async (thread) => {
      await dropLastReply(thread, { keep: true })
      return true
    },
    (thread, task) => carryOn(thread, task),
    reasonFor,
  )
}

const notWaiting = "That step is no longer waiting."

export async function goAhead(chat: string): Promise<Sent> {
  const into = z.uuid().parse(chat)
  if (!(await getSetting("provider"))) return { error: connectFirst }
  return startInChat(
    into,
    "reply",
    async (thread) => (await moveHeld(thread, "waiting", "approved")) > 0 || { error: notWaiting },
    (thread, task) => carryOn(thread, task),
    reasonFor,
  )
}

export async function declineHeld(chat: string): Promise<Sent> {
  const into = z.uuid().parse(chat)
  if (!(await moveHeld(into, "waiting", "declined"))) return { error: notWaiting }
  revalidatePath("/", "layout")
  return { chat: into }
}

export async function uploadDocument(chat: string | null, form: FormData): Promise<Sent> {
  const into = chatId.parse(chat)
  const file = form.get("file")
  if (!(file instanceof File)) return {}
  if (!file.size) return { error: `${file.name} is empty.` }
  if (!(await getSetting("provider"))) return { error: connectFirst }
  let content: ReadDocument
  try {
    content = await documentText(file)
  } catch (error) {
    return { error: reasonFor(error) }
  }
  const said = text(form, "text")
  return startInChat(
    into,
    "import",
    async (thread) => {
      await say(thread, said || `Uploaded ${file.name}`, {
        name: file.name,
        type: file.type || "application/octet-stream",
      })
      return true
    },
    async (thread, task) => {
      task.step("import_document", file.name)
      const given = { name: file.name, ...content, origin: "upload" }
      const result = await runSkill("import_document", given, {
        unattended: false,
        taskId: task.id,
        signal: task.signal,
      })
      await addCard(thread, "import_document", given, result)
      if (said || (await openSetup()).length) {
        task.saved()
        await reply(thread, task)
      }
    },
    reasonFor,
  )
}

export async function renameChat(chat: string, title: string): Promise<Sent> {
  const id = z.uuid().parse(chat)
  const name = z.string().trim().min(1).max(80).safeParse(title)
  if (!name.success) return { error: "A name is 1 to 80 characters." }
  if (!(await renameThread(id, name.data))) return { error: deleted }
  revalidatePath("/", "layout")
  return { chat: id }
}

export async function deleteChat(chat: string) {
  const id = z.uuid().parse(chat)
  const running = await runningTask(id)
  if (running) stopTask(running)
  await deleteThread(id)
  revalidatePath("/", "layout")
  redirect("/")
}

export async function stopWork(taskId: string) {
  stopTask(z.uuid().parse(taskId))
}

async function learningsChanged() {
  await rankJobs()
  revalidatePath("/", "layout")
}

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

export async function changeLearning(id: string, _: FormState, form: FormData): Promise<FormState> {
  const checked = check(learningForm, form)
  if (!checked.ok) return { errors: checked.errors }
  await editLearning(z.uuid().parse(id), checked.values.statement, checked.values.terms)
  await learningsChanged()
  return { saved: true }
}

const nodeKey = z.string().min(1).max(300)
const offMap = "That is no longer on the map."

function answered(field: string, change: { ok: true } | { ok: false; reason: string }): FormState {
  if (!change.ok) return { errors: { [field]: [change.reason] } }
  revalidatePath("/", "layout")
  return { saved: true }
}

export async function renameNode(key: string, _: FormState, form: FormData): Promise<FormState> {
  const checked = check(nodeNameForm, form)
  if (!checked.ok) return { errors: checked.errors }
  const node = nodeKey.safeParse(key)
  if (!node.success) return { errors: { name: [offMap] } }
  return answered("name", await renameOnMap(node.data, checked.values.name))
}

export async function setSpellings(key: string, _: FormState, form: FormData): Promise<FormState> {
  const checked = check(spellingsForm, form)
  if (!checked.ok) return { errors: checked.errors }
  const node = nodeKey.safeParse(key)
  if (!node.success) return { errors: { spellings: [offMap] } }
  return answered("spellings", await spellOnMap(node.data, checked.values.spellings))
}

export async function mergeNode(key: string, _: FormState, form: FormData): Promise<FormState> {
  const checked = check(mergeForm, form)
  if (!checked.ok) return { errors: checked.errors }
  const node = nodeKey.safeParse(key)
  if (!node.success) return { errors: { into: [offMap] } }
  const into = await keyNamed(checked.values.into)
  if (!into) return { errors: { into: ["No node on the map is called that."] } }
  return answered("into", await mergeOnMap(node.data, into))
}

export async function setHidden(key: string, hidden: boolean): Promise<{ error?: string }> {
  const asked = z.object({ key: nodeKey, hidden: z.boolean() }).safeParse({ key, hidden })
  if (!asked.success) return { error: offMap }
  const change = await hideOnMap(asked.data.key, asked.data.hidden)
  if (!change.ok) return { error: change.reason }
  revalidatePath("/", "layout")
  return {}
}

export async function notProof(jobId: string, requirement: string, factId: string) {
  const asked = z
    .object({ jobId: z.uuid(), requirement: z.string().min(1).max(500), factId: z.uuid() })
    .parse({ jobId, requirement, factId })
  const changed = await markNotProof(asked.jobId, asked.requirement, asked.factId)
  await correctReviewCards(asked.jobId, (review) =>
    withoutFact(review, asked.requirement, asked.factId),
  )
  revalidatePath("/", "layout")
  return changed
}

const suggestion = z.object({ key: nodeKey, phrase: z.string().min(1).max(200) })

export async function addSpelling(key: string, phrase: string): Promise<{ error?: string }> {
  const asked = suggestion.safeParse({ key, phrase })
  if (!asked.success) return { error: offMap }
  const change = await addSuggestedSpelling(asked.data.key, asked.data.phrase)
  if (!change.ok) return { error: change.reason }
  revalidatePath("/", "layout")
  return {}
}

export async function dismissSuggestion(key: string, phrase: string) {
  const asked = suggestion.parse({ key, phrase })
  await dismissSpelling(asked.key, asked.phrase)
  revalidatePath("/", "layout")
}

export async function askAboutNode(key: string): Promise<Sent> {
  const node = nodeKey.safeParse(key)
  if (!node.success) return { error: offMap }
  if (!(await getSetting("provider"))) return { error: connectFirst }
  const [card] = await nodeCards(node.data)
  if (!card) return { error: offMap }
  return startInChat(
    null,
    "reply",
    (thread) => userSaid(thread, `What do you know about ${card.name}?`),
    async (thread, task) => {
      task.step("map_node", card.name)
      await addMessage(thread, "agent", "", { kind: "map_node", ...card })
      task.saved()
      await reply(thread, task)
    },
    reasonFor,
    card.name,
  )
}

export async function answerGap(id: string, yes: boolean) {
  const saved = await answerQuestion(z.uuid().parse(id), yes)
  if (!saved) revalidatePath("/", "layout")
  return saved
}

export async function undoGap(id: string) {
  await undoAnswer(z.uuid().parse(id))
  revalidatePath("/", "layout")
}

export async function saveNotifications(_: FormState, form: FormData): Promise<FormState> {
  const checked = check(notifyForm, form)
  if (!checked.ok) return { errors: checked.errors }
  revalidatePath("/settings")
  if (!checked.values.pushUrl) {
    await clearSetting("pushUrl")
    return { saved: true }
  }
  await setSetting("pushUrl", checked.values.pushUrl)
  const { sent } = await callTool("notify", {
    title: "Provenfit",
    message: "Notifications are set up.",
  })
  return sent
    ? { saved: true }
    : { errors: { pushUrl: ["Saved, but the test notification was not accepted there."] } }
}

export async function moveApplication(jobId: string, form: FormData) {
  const stage = z.enum(stages).safeParse(text(form, "stage"))
  if (!stage.success) return
  await setStage(z.uuid().parse(jobId), stage.data)
  revalidatePath("/", "layout")
}

export async function addProfileFact(_: FormState, form: FormData): Promise<FormState> {
  const checked = check(factForm, form)
  if (!checked.ok) return { errors: checked.errors }
  const { duplicate } = await addFact(checked.values.text)
  if (duplicate) return { errors: { text: ["That fact is already saved."] } }
  await afterFactsChanged()
  revalidatePath("/", "layout")
  return { saved: true }
}

export async function changeProfileFact(
  id: string,
  _: FormState,
  form: FormData,
): Promise<FormState> {
  const checked = check(factForm, form)
  if (!checked.ok) return { errors: checked.errors }
  if (!(await changeFact(z.uuid().parse(id), checked.values.text)))
    return { error: "That fact is no longer in use." }
  await afterFactRetired(id)
  await afterFactsChanged()
  revalidatePath("/", "layout")
  return { saved: true }
}

export async function removeProfileFact(id: string) {
  if (!(await removeFact(z.uuid().parse(id)))) return
  await afterFactRetired(id)
  await rankJobs()
  revalidatePath("/", "layout")
}

export async function retireFacts(ids: string[]) {
  let retired = 0
  for (const id of z.array(z.uuid()).max(200).parse(ids))
    if (await removeFact(id)) {
      await afterFactRetired(id)
      retired++
    }
  if (retired) await rankJobs()
  revalidatePath("/", "layout")
  return retired
}

export async function changeEntry(id: string, _: FormState, form: FormData): Promise<FormState> {
  const checked = check(entryForm, form)
  if (!checked.ok) return { errors: checked.errors }
  if (!(await editEntry(z.uuid().parse(id), checked.values)))
    return { error: "That entry is no longer there." }
  revalidatePath("/", "layout")
  return { saved: true }
}

export async function showEntry(id: string, shown: boolean) {
  if (!(await setEntryHidden(z.uuid().parse(id), !shown))) return
  await rankJobs()
  revalidatePath("/", "layout")
}

export async function moveEntryFact(factId: string, entryId: string | null) {
  const id = z.uuid().parse(factId)
  if (!(await moveFact(id, z.uuid().nullable().parse(entryId)))) return
  await afterFactRetired(id)
  await rankJobs()
  revalidatePath("/", "layout")
}

export async function saveContact(_: FormState, form: FormData): Promise<FormState> {
  const checked = check(contactForm, form)
  if (!checked.ok) return { errors: checked.errors }
  const { name, title, email, phone, address } = checked.values
  const { links } = (await getSetting("contact")) ?? {}
  await setSetting("contact", {
    name: name || undefined,
    title: title || undefined,
    email: email || undefined,
    phone: phone || undefined,
    address: address || undefined,
    links,
  })
  revalidatePath("/profile")
  return { saved: true }
}

const linkNamed = z.string().trim().min(1).max(2000)

export async function addLink(_: FormState, form: FormData): Promise<FormState> {
  const checked = check(linkForm, form)
  if (!checked.ok) return { errors: checked.errors }
  await changeLinks([{ url: checked.values.url }])
  revalidatePath("/profile")
  return { saved: true }
}

export async function changeLink(url: string, change: { kind?: LinkKind; onResume?: boolean }) {
  const { kind, onResume } = z
    .object({ kind: z.enum(linkKinds), onResume: z.boolean() })
    .partial()
    .parse(change)
  await changeLinks([{ url: linkNamed.parse(url), kind, onResume }])
  revalidatePath("/profile")
}

function reader(link: Link, pdf?: ReadDocument) {
  switch (link.kind) {
    case "github": {
      const target = githubTarget(link.url)
      if ("refused" in target) return { error: target.refused }
      return { skill: "import_github", input: target }
    }
    case "site":
      return { skill: "import_document", input: { name: link.url, url: link.url, origin: "chat" } }
    case "linkedin":
      return {
        skill: "import_document",
        input: { name: link.url, ...pdf, origin: "upload" },
      }
  }
}

export async function readLink(url: string, form: FormData): Promise<Sent> {
  const named = linkNamed.safeParse(url)
  const links = (await getSetting("contact"))?.links ?? []
  const row = named.success ? links[sameLinkAt(links, named.data)] : undefined
  if (!row) return { error: "That link is no longer in your list." }
  const link = linkKind(row.url) === "linkedin" ? { ...row, kind: "linkedin" as const } : row
  if (!(await getSetting("provider"))) return { error: connectFirst }
  const file = form.get("file")
  let pdf: ReadDocument | undefined
  if (link.kind === "linkedin") {
    if (!(file instanceof File) || !file.size)
      return { error: 'Attach the PDF from "Save to PDF" on your LinkedIn profile.' }
    try {
      pdf = await documentText(file)
    } catch (error) {
      return { error: reasonFor(error) }
    }
  }
  const shown = shownLink(link.url)
  const read = reader(link, pdf)
  if ("error" in read) return read
  const { skill, input } = read
  const sent = await startInChat(
    null,
    "import",
    async (thread) => {
      const attached =
        file instanceof File && pdf
          ? { file: { name: file.name, type: file.type || "application/pdf" } }
          : undefined
      await addMessage(thread, "user", `Read ${shown}.`, undefined, attached)
      return true
    },
    async (thread, task) => {
      task.step(skill, shown)
      const result = await runSkill(skill, input, {
        unattended: false,
        taskId: task.id,
        signal: task.signal,
        progress: (detail) => task.step(skill, detail),
      })
      await addCard(thread, skill, input, result)
    },
    reasonFor,
    `Read ${shown}`,
  )
  if (!sent.chat) return sent
  redirect(`/chat/${sent.chat}`)
}

export async function removeLink(url: string) {
  await changeLinks([{ url: linkNamed.parse(url), remove: true }])
  revalidatePath("/profile")
}

export async function saveSearchForm(_: FormState, form: FormData): Promise<FormState> {
  const checked = check(searchForm, form)
  if (!checked.ok) return { errors: checked.errors }
  const { name, titles, country, sources } = checked.values
  const boards = z.array(z.enum(sourceIds)).safeParse(sources)
  if (!boards.success) return { errors: { sources: ["Choose boards from the list."] } }
  await saveSearch(name, { titles, sources: boards.data, country: country || undefined })
  revalidatePath("/", "layout")
  return { saved: true }
}

export async function switchSearchDaily(id: string, daily: boolean) {
  await setSearchDaily(z.uuid().parse(id), daily)
  revalidatePath("/searches")
}

export async function removeSearch(id: string) {
  await deleteSearch(z.uuid().parse(id))
  revalidatePath("/", "layout")
}
