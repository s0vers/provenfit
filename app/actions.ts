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
import { connectProvider, reasonFor } from "@/lib/ai/check"
import { gatewayChoice } from "@/lib/ai/gateway"
import { setStage } from "@/lib/applications"
import { stages } from "@/lib/applications/stages"
import { jobById, pinJob } from "@/lib/jobs/job"
import { jobCursor, jobFilters, jobRow, listJobs, type JobListRow } from "@/lib/jobs/list"
import { deleteSearch, saveSearch, setSearchDaily } from "@/lib/jobs/searches"
import { sourceIds } from "@/lib/jobs/sources"
import { documentText, type ReadDocument } from "@/lib/knowledge/document"
import { editEntry, moveFact, setEntryHidden } from "@/lib/knowledge/entries"
import { addFact, changeFact, removeFact } from "@/lib/knowledge/facts"
import {
  keyNamed,
  nodeCards,
  mergeNode as mergeOnMap,
  renameNode as renameOnMap,
  setHidden as hideOnMap,
  setSpellings as spellOnMap,
} from "@/lib/knowledge/map"
import { rankAround, rankJobs } from "@/lib/jobs/matches"
import { rejectJob, withdrawRejection } from "@/lib/learning/feedback"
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
import { keepGithubToken } from "@/lib/github/token"
import { changeLinks, clearSetting, getSetting, setSetting } from "@/lib/settings"
import {
  githubUser,
  linkKind,
  linkKinds,
  sameLinkAt,
  shownLink,
  type Link,
  type LinkKind,
} from "@/lib/settings/links"
import { checkReady, runSkill } from "@/lib/skills"
import { NotReady } from "@/lib/skills/define"
import type { SkillResult } from "@/lib/skills/results"
import {
  addCard,
  addMessage,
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
} from "@/lib/threads"
import { carryOn, holdWithFirst, reply } from "@/lib/threads/reply"
import { connectFromMessage, openSetup } from "@/lib/threads/setup"
import { callTool } from "@/lib/tools"
import {
  lastEnd,
  lastTaskOfKind,
  runningTask,
  runningTaskOfKind,
  startTask,
  stopTask,
  type TaskHandle,
} from "@/lib/worker/tasks"

const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim()

const isTimeZone = (zone: string) => Intl.supportedValuesOf("timeZone").includes(zone)

/** Checks the provider with one real call, and saves it only when that call is answered. */
export async function saveProvider(_: FormState, form: FormData): Promise<FormState> {
  const saved = await getSetting("apiKey")
  const checked = check(providerForm(Boolean(saved)), form)
  if (!checked.ok) return { errors: checked.errors }
  const { provider, baseUrl, model } = checked.values
  const local = provider === "openai-compatible"
  // A key left blank keeps the one already saved, since the browser is never sent it to fill the field.
  const apiKey = checked.values.apiKey || saved
  // A local server serves one model, so it stands in for all three tiers.
  const models = local && model ? { smart: model, mid: model, fast: model } : null

  // Anthropic with an address is a gateway, whose own names for the models are asked of it.
  const gateway =
    provider === "anthropic" && baseUrl && apiKey ? await gatewayChoice({ baseUrl, apiKey }) : null
  if (gateway && "missing" in gateway) return { errors: { baseUrl: [gateway.missing] } }
  const answered = await connectProvider(
    gateway?.choice ?? { provider, apiKey, baseUrl: local ? baseUrl || null : null, models },
  )
  if (!answered.ok) return { error: answered.reason }
  revalidatePath("/", "layout")
  return { saved: true }
}

export async function saveJobAgeLimit(_: FormState, form: FormData): Promise<FormState> {
  const checked = check(jobsForm, form)
  if (!checked.ok) return { errors: checked.errors }
  await setSetting("jobAgeLimitDays", checked.values.jobAgeLimitDays)
  revalidatePath("/", "layout")
  return { saved: true }
}

export async function saveBudget(_: FormState, form: FormData): Promise<FormState> {
  const checked = check(budgetForm, form)
  if (!checked.ok) return { errors: checked.errors }
  await setSetting("dailyBudgetUsd", checked.values.dailyBudgetUsd)
  await setSetting("timeZone", checked.values.timeZone)
  revalidatePath("/", "layout")
  return { saved: true }
}

/**
 * What sending something into a chat answers with: the chat it went into, the task now working on it, or why not.
 * `waiting` says it is held in that chat for the user's Go, with nothing running yet.
 */
export type Sent = { chat?: string; taskId?: string; error?: string; waiting?: boolean }

const busy = "Provenfit is still working on the last message."
const connectFirst = "Connect a model first: paste your API key in a message."
const deleted = "That chat was deleted."

// A chat is named by its id, or by null for a new chat that the first message makes. Both come from the browser.
const chatId = z.uuid().nullable()

// Postgres's code for a missing row a foreign key points at: here, a chat deleted while work was starting in it.
const chatGone = (error: unknown) => (error as { code?: string }).code === "23503"

/**
 * Starts work in a chat as a task, the one way every action does. A null chat is made here, so a chat exists
 * only once something is said in it. The task is claimed before `first` stores anything, so a request that
 * finds the chat busy stores nothing. `first` answers true to go on, or what to answer instead, as when GitHub
 * refused a token: what it stored stays, and no task runs.
 */
async function startInChat(
  chat: string | null,
  kind: string,
  first: (thread: string) => Promise<true | Sent>,
  work: (thread: string, task: TaskHandle) => Promise<void>,
  reason: (error: unknown) => string,
  /** A name for the chat this makes, when the work already says what it is, so no model names it. */
  title = "",
): Promise<Sent> {
  const found = chat ? await findThread(chat) : null
  if (chat && !found) return { error: deleted }
  // A task that a restart cut off is closed here, or it would hold the chat busy for good.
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
    // A chat made for this request and left with nothing in it is not kept.
    if (!chat) await deleteThread(thread)
    if (chatGone(error)) return { error: deleted }
    throw error
  }
  // Named beside the task, not in it, so Stop and the busy chat never wait on a name. A failure leaves the
  // chat unnamed, and the next turn tries again.
  if (taskId && !(found?.title ?? title) && (await getSetting("provider")))
    void nameThread(thread).catch(() => {})
  revalidatePath("/", "layout")
  return taskId ? { chat: thread, taskId } : declined
}

/**
 * Stores the user's words in a chat. A GitHub token in them is taken out first, by rule, so it never reaches a
 * model; the reply that follows is told GitHub is connected and reads the repositories. A token GitHub refuses
 * is answered here, with no model asked, and no reply follows.
 */
async function say(thread: string, said: string, file?: { name: string; type: string }) {
  const { words, token } = await keepGithubToken(said)
  await addMessage(thread, "user", words, undefined, { file })
  if (token !== "refused") return true
  await addMessage(
    thread,
    "agent",
    "GitHub did not accept that token. Check that it has not expired and can read repositories, then send it again.",
  )
  return {}
}

/** Stores what a button said on the user's behalf, as the step a task takes before its work starts. */
const userSaid = async (thread: string, words: string) => {
  await addMessage(thread, "user", words)
  return true as const
}

/**
 * Adds the user's message to a chat, or to a new one, and starts the agent's answer as a task. It returns as
 * soon as the task has started; the chat follows the task from there.
 */
export async function sendMessage(chat: string | null, form: FormData): Promise<Sent> {
  // A run of blank lines says nothing and makes a message a screen tall.
  const message = text(form, "text").replace(/\n{3,}/g, "\n\n")
  if (!message) return {}
  const into = chatId.parse(chat)
  // Until a model is connected no model can answer. The message is read here for a key or a server address.
  if (!(await getSetting("provider"))) {
    if (into && !(await findThread(into))) return { error: deleted }
    // Connecting GitHub needs no model, so a task can be running here even now.
    if (into && (await runningTask(into))) return { error: busy }
    // The day's budget and the morning search follow the user's clock, which only the browser knows.
    const zone = z.string().refine(isTimeZone).safeParse(text(form, "timeZone"))
    if (zone.success && !(await getSetting("timeZone"))) await setSetting("timeZone", zone.data)
    const thread = into ?? (await newThread("general", ""))
    await connectFromMessage(thread, message)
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

// A job is named by its id alone, which arrives from the browser and is checked here.
const jobNamed = z.uuid()

/** What a job row shows when it is opened in place. */
export type LoadedJob = Awaited<ReturnType<typeof loadJob>>

/** One job's details for the row that was clicked: its review, what is written for it, and its posting. */
export async function loadJob(jobId: string) {
  const named = jobNamed.safeParse(jobId)
  if (!named.success) return null
  const found = await jobById(named.data)
  if (!found) return null
  const { job, review, written, stage, pinned, shelf } = found
  return {
    title: job.title,
    company: job.company,
    url: job.url,
    // Enough of the posting to recognise it; the whole of it is on its page and on the board.
    description: job.description.slice(0, 1200),
    review,
    written,
    stage,
    pinned,
    shelf,
  }
}

// A page of the Jobs list is as many rows as a long scroll shows at once.
const jobsPage = 50

/** The next page of jobs on the Jobs page, after the last row it shows. */
export async function loadJobs(filters: unknown, after: unknown) {
  const wanted = jobFilters.safeParse(filters)
  const from = jobCursor.nullable().safeParse(after)
  if (!wanted.success || !from.success) return { rows: [], next: null }
  return listJobs(wanted.data, from.data, jobsPage)
}

/** One job as the Jobs list shows it, for the Add a job card once the job it added is stored. */
export async function loadJobRow(jobId: string) {
  const named = jobNamed.safeParse(jobId)
  return named.success ? jobRow(named.data) : null
}

/** What the Add a job card shows: the last job added from it, running or ended, and what that cost. */
export type AddedJob = {
  taskId: string
  running: boolean
  row: JobListRow | null
  error: string | null
  /** How many model calls it made: none when the job was already stored. */
  calls: number
  /** What those calls cost, or null when the model has no known price. */
  usd: number | null
}

export async function lastAddedJob(): Promise<AddedJob | null> {
  const last = await lastTaskOfKind("add_job")
  if (!last) return null
  return {
    taskId: last.id,
    running: last.state === "running",
    row: last.jobId ? await jobRow(last.jobId) : null,
    error: last.state === "failed" ? last.error : null,
    calls: last.calls,
    usd: last.usd,
  }
}

const addingAlready = "Provenfit is still adding the last job."
const notAPosting = "Paste a link to the posting, or its whole text."

/**
 * Adds one job from a link or a posting's text, as a task that reports into no chat: it reads the posting, keeps
 * the job it stored as its result, then reviews it. A job already stored is shown as it is and spends nothing.
 * One add runs at a time.
 */
export async function addJob(said: string): Promise<{ taskId?: string; error?: string }> {
  const given = z.string().trim().max(50_000).safeParse(said)
  if (!given.success || !given.data) return { error: notAPosting }
  const value = given.data
  const link = /^https?:\/\/\S+$/i.test(value) ? value : null
  if (!link && value.length < 200) return { error: notAPosting }
  if (!(await getSetting("provider"))) return { error: connectFirst }
  if (await runningTaskOfKind("add_job")) return { error: addingAlready }
  const taskId = await startTask(
    "add_job",
    null,
    async (task) => {
      const context = { unattended: false, taskId: task.id, signal: task.signal }
      task.step("read_posting", link ?? "the pasted posting")
      const read = await runSkill("read_posting", link ? { link } : { text: value }, context)
      if (read.kind !== "read_posting") return
      await task.result(read.jobId)
      if (read.found) return
      task.step("review_job", read.title)
      await runSkill("review_job", { jobId: read.jobId }, context)
    },
    reasonFor,
  )
  revalidatePath("/jobs")
  return { taskId }
}

/** Pins a job, so it stays listed however old it gets, or unpins it. */
export async function setPinned(jobId: string, pinned: boolean) {
  await pinJob(jobNamed.parse(jobId), z.boolean().parse(pinned))
  revalidatePath("/", "layout")
}

/** Takes back "Not a fit". Postings much like it were ranked lower for it, so they are ranked again. */
export async function moveBack(jobId: string) {
  const job = jobNamed.parse(jobId)
  await withdrawRejection(job)
  await rankAround(job)
  revalidatePath("/", "layout")
}

/** What a button on a job can start, and the skill and words for each. */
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

/**
 * Does one thing with one job, straight away, in the chat the button is in, or, pressed on a page, in the job's
 * own chat, which is made the first time. The button names the job and the skill, so there is nothing for a
 * model to decide, and waiting for one to decide it was most of the wait. The request is shown as the user's
 * message and the result as the agent's card, as if it had been asked for in words. Pressed on a page, the user
 * stays there and the row follows the task.
 */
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
  // Looked up before any chat is made, so a job that is gone leaves nothing behind.
  const found = await jobById(jobId)
  if (!found) return { error: "That job could not be found." }
  const { title, company } = found.job
  const into = asked.data.chat ?? (await jobThread(jobId))
  if (!into) return { error: "That job could not be found." }
  const given = { jobId, ...("input" in chosen ? chosen.input : {}) }
  const words = `${chosen.words} "${title}" at ${company}.`
  // A step that needs another first, such as an ATS check before the resume, costs more than the button
  // named, so both wait on one card for the user's Go. Nothing runs meanwhile, so no task is started.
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

/**
 * Runs the one skill a button named, in a chat, with no model, and puts its card there. A failure is kept as a
 * failed step with what the skill was given, so taking the turn again runs the same skill and asks no model.
 */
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

/**
 * Takes again a turn a button started, which failed or was stopped: its skill runs again with what it was given,
 * as the button ran it, with no model asked what was meant. Null when the last turn was not a button's.
 */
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

/** Opens the job's own chat, making it the first time. The one job button that leaves the page. */
export async function discuss(jobId: string): Promise<Sent> {
  const named = jobNamed.safeParse(jobId)
  const chat = named.success ? await jobThread(named.data) : null
  if (!chat) return { error: "That job could not be found." }
  revalidatePath("/", "layout")
  redirect(`/chat/${chat}`)
}

/**
 * Records "Not a fit" pressed on a page, at once and with no reason, so no model is asked and no chat is made.
 * Postings much like it rank lower from now on. A reason can still be given in the job's chat.
 */
export async function notAFit(jobId: string) {
  const job = jobNamed.parse(jobId)
  await rejectJob(job, null)
  await rankAround(job)
  revalidatePath("/", "layout")
}

/** Records "I applied" pressed on a page. It needs no model, so it is written straight to the job. */
export async function markApplied(jobId: string) {
  await setStage(jobNamed.parse(jobId), "applied")
  revalidatePath("/", "layout")
}

/** Forgets the GitHub connection. Facts already read from repositories stay until the user removes them. */
export async function disconnectGithub() {
  await forgetGithub()
  revalidatePath("/", "layout")
}

/** Starts a sign-in to GitHub from a page, and answers with the code to show, or why there is none. */
export async function startGithub(): Promise<SkillResult | { error: string }> {
  try {
    return await runSkill("connect_github", {}, { unattended: false })
  } catch (error) {
    return { error: reasonFor(error) }
  }
}

/**
 * Starts a sign-in to GitHub in a chat, or in a new one, straight away: the button for it, and the same words
 * typed, need no model to work out what was meant. The code to enter shows as the agent's card.
 */
export async function connectGithubInChat(chat: string | null): Promise<Sent> {
  return startInChat(
    chatId.parse(chat),
    "skill",
    (thread) => userSaid(thread, "Connect GitHub"),
    (thread, task) => runPressed(thread, task, "connect_github", {}),
    reasonFor,
  )
}

/** Asked on a timer by the card showing a sign-in code: has the user entered it on GitHub yet? */
export async function checkGithub(userCode: string): Promise<SignInState> {
  const code = z.string().min(1).max(20).safeParse(userCode)
  if (!code.success) return { state: "over", login: null }
  try {
    const now = await checkGithubSignIn(code.data)
    if (now.state === "connected") revalidatePath("/", "layout")
    return now
  } catch {
    // GitHub not answering for a moment is not the end of the sign-in. The card asks again.
    return { state: "waiting", interval: 5 }
  }
}

/** Whether Provenfit may read any repository yet, asked after the user comes back from choosing them. */
export async function githubRepositoriesChosen() {
  const token = await getSetting("githubToken")
  return token !== null && (await hasChosenRepositories(token))
}

/**
 * Reads the signed-in user's repositories, straight away, as their next message in a chat. The card that
 * finished the sign-in asks for it, so there is nothing for a model to decide.
 */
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

/**
 * Replaces a message the user sent with new words and answers from there. Everything said after the old
 * message is removed from the chat, as it answered words that are no longer there.
 */
export async function editMessage(chat: string, id: string, form: FormData): Promise<Sent> {
  const message = text(form, "text")
  if (!message) return {}
  const into = z.uuid().parse(chat)
  const source = z.uuid().parse(id)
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

/** Answers the user's last message in a chat again, in place of the answer it got or after a reply that failed. */
export async function retryReply(chat: string): Promise<Sent> {
  const into = z.uuid().parse(chat)
  if (!(await getSetting("provider"))) return { error: connectFirst }
  // The document is not kept, so there is nothing here to read again and nothing to answer about.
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

/**
 * Answers the user's last message again from where the failed or stopped turn got to. What the agent said is
 * dropped and every tool and skill it ran is kept, so the new turn is shown that work and does not pay for it
 * twice.
 */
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
    // A Go the failure cut off is finished first, so the user is not asked for it twice.
    (thread, task) => carryOn(thread, task),
    reasonFor,
  )
}

const notWaiting = "That step is no longer waiting."

/**
 * Runs the paid steps the chat's last turn stopped at, which the user has seen the cost of, then lets the agent
 * finish the turn. They run straight away, with the input they were held with, so no model is asked again what
 * was meant.
 */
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

/** Says no to the paid steps the chat's last turn stopped at. Nothing runs and no model is asked. */
export async function declineHeld(chat: string): Promise<Sent> {
  const into = z.uuid().parse(chat)
  if (!(await moveHeld(into, "waiting", "declined"))) return { error: notWaiting }
  revalidatePath("/", "layout")
  return { chat: into }
}

/**
 * Reads an uploaded document and starts a task that saves its facts and shows them in a chat, or in a new one.
 * Words sent with the document are part of the same message and are answered once the document is read.
 */
export async function uploadDocument(chat: string | null, form: FormData): Promise<Sent> {
  const into = chatId.parse(chat)
  const file = form.get("file")
  if (!(file instanceof File)) return {}
  if (!file.size) return { error: `${file.name} is empty.` }
  if (!(await getSetting("provider"))) return { error: connectFirst }
  // Read before anything is stored: a file that cannot be read is not part of the chat, nor makes one.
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
    // The document is read whatever GitHub makes of a token sent with it.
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
      // Words sent with the document are answered. So is a new user's first resume, to take them on to the
      // next step; otherwise the card is the answer.
      if (said || (await openSetup()).length) {
        task.saved()
        await reply(thread, task)
      }
    },
    reasonFor,
  )
}

/** Gives a chat the name the user chose. A name made for it later never replaces this one. */
export async function renameChat(chat: string, title: string): Promise<Sent> {
  const id = z.uuid().parse(chat)
  const name = z.string().trim().min(1).max(80).safeParse(title)
  if (!name.success) return { error: "A name is 1 to 80 characters." }
  if (!(await renameThread(id, name.data))) return { error: deleted }
  revalidatePath("/", "layout")
  return { chat: id }
}

/**
 * Deletes a chat and its messages, and opens a new chat in its place. A reply running in it is stopped first,
 * so it does not go on calling the model for a chat that is gone; its task stays, with what it cost. Facts and
 * written documents its skills stored stay too.
 */
export async function deleteChat(chat: string) {
  const id = z.uuid().parse(chat)
  const running = await runningTask(id)
  if (running) stopTask(running)
  await deleteThread(id)
  revalidatePath("/", "layout")
  redirect("/")
}

/** Stops the task working in a chat. What it already saved stays. */
export async function stopWork(taskId: string) {
  stopTask(z.uuid().parse(taskId))
}

// What the user has taught changes the order of every list, so each of these ranks again. Ranking is free.
async function learningsChanged() {
  await rankJobs()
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

export async function changeLearning(id: string, _: FormState, form: FormData): Promise<FormState> {
  const checked = check(learningForm, form)
  if (!checked.ok) return { errors: checked.errors }
  await editLearning(z.uuid().parse(id), checked.values.statement, checked.values.terms)
  await learningsChanged()
  return { saved: true }
}

// A node is named by its key, which arrives from the browser and may name one merged away since the card was drawn.
const nodeKey = z.string().min(1).max(300)
const offMap = "That is no longer on the map."

/** What a change to the map answers a form with: saved, or why not, under the field that asked for it. */
function answered(field: string, change: { ok: true } | { ok: false; reason: string }): FormState {
  if (!change.ok) return { errors: { [field]: [change.reason] } }
  revalidatePath("/", "layout")
  return { saved: true }
}

/** Shows a node under another name. What routing matches it by is unchanged. */
export async function renameNode(key: string, _: FormState, form: FormData): Promise<FormState> {
  const checked = check(nodeNameForm, form)
  if (!checked.ok) return { errors: checked.errors }
  const node = nodeKey.safeParse(key)
  if (!node.success) return { errors: { name: [offMap] } }
  return answered("name", await renameOnMap(node.data, checked.values.name))
}

/** Replaces the spellings a message must use to name a node. Its own name always stays one. */
export async function setSpellings(key: string, _: FormState, form: FormData): Promise<FormState> {
  const checked = check(spellingsForm, form)
  if (!checked.ok) return { errors: checked.errors }
  const node = nodeKey.safeParse(key)
  if (!node.success) return { errors: { spellings: [offMap] } }
  return answered("spellings", await spellOnMap(node.data, checked.values.spellings))
}

/** Merges a node into the one the user named, which takes its facts and spellings from the next build. */
export async function mergeNode(key: string, _: FormState, form: FormData): Promise<FormState> {
  const checked = check(mergeForm, form)
  if (!checked.ok) return { errors: checked.errors }
  const node = nodeKey.safeParse(key)
  if (!node.success) return { errors: { into: [offMap] } }
  const into = await keyNamed(checked.values.into)
  if (!into) return { errors: { into: ["No node on the map is called that."] } }
  return answered("into", await mergeOnMap(node.data, into))
}

/** Hides a node from the map and from routing, or shows it again. Its facts stay facts. */
export async function setHidden(key: string, hidden: boolean): Promise<{ error?: string }> {
  const asked = z.object({ key: nodeKey, hidden: z.boolean() }).safeParse({ key, hidden })
  if (!asked.success) return { error: offMap }
  const change = await hideOnMap(asked.data.key, asked.data.hidden)
  if (!change.ok) return { error: change.reason }
  revalidatePath("/", "layout")
  return {}
}

/**
 * Asks about a node in a new chat named for it: the question shows as the user's message, the node's card as
 * the agent's, and the reply that follows is given the card's facts, so it needs no round to look them up.
 */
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

/**
 * Answers a gap question. A yes becomes a fact, and everything is ranked again. The fact saved is returned for
 * the question's row to show, and that row refreshes the page once it has, so the page is left as it is here.
 */
export async function answerGap(id: string, yes: boolean) {
  const saved = await answerQuestion(z.uuid().parse(id), yes)
  if (!saved) revalidatePath("/", "layout")
  return saved
}

/** Takes back the answer just given to a gap question, deleting the fact it saved. */
export async function undoGap(id: string) {
  await undoAnswer(z.uuid().parse(id))
  revalidatePath("/", "layout")
}

/**
 * Saves the ntfy topic and sends one notification to it, so the user sees at once that it reaches them. An
 * empty address switches notifications off.
 */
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

/** Moves an application to the stage chosen on the Applications page. */
export async function moveApplication(jobId: string, form: FormData) {
  const stage = z.enum(stages).safeParse(text(form, "stage"))
  if (!stage.success) return
  await setStage(z.uuid().parse(jobId), stage.data)
  revalidatePath("/", "layout")
}

/** Adds a statement the user typed on the Profile page to their facts. */
export async function addProfileFact(_: FormState, form: FormData): Promise<FormState> {
  const checked = check(factForm, form)
  if (!checked.ok) return { errors: checked.errors }
  const { duplicate } = await addFact(checked.values.text)
  if (duplicate) return { errors: { text: ["That fact is already saved."] } }
  await afterFactsChanged()
  revalidatePath("/", "layout")
  return { saved: true }
}

/** Rewords a fact. What cited the old wording is marked stale, and the new wording may prove something open. */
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

/**
 * Retires the older facts a resume card listed as saying what the resume says. They are kept as history, as a
 * corrected fact is, and what cited them goes stale. How many were still in use.
 */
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

/** Changes the header of one entry of the user's resume, as written documents then show it. */
export async function changeEntry(id: string, _: FormState, form: FormData): Promise<FormState> {
  const checked = check(entryForm, form)
  if (!checked.ok) return { errors: checked.errors }
  if (!(await editEntry(z.uuid().parse(id), checked.values)))
    return { error: "That entry is no longer there." }
  revalidatePath("/", "layout")
  return { saved: true }
}

/** Hides an entry from the writer and the map, or shows it again. The map follows when jobs are ranked. */
export async function showEntry(id: string, shown: boolean) {
  if (!(await setEntryHidden(z.uuid().parse(id), !shown))) return
  await rankJobs()
  revalidatePath("/", "layout")
}

/**
 * Files a fact under another entry, or none. What cited it rested on where it was filed, so it goes stale.
 */
export async function moveEntryFact(factId: string, entryId: string | null) {
  const id = z.uuid().parse(factId)
  if (!(await moveFact(id, z.uuid().nullable().parse(entryId)))) return
  await afterFactRetired(id)
  await rankJobs()
  revalidatePath("/", "layout")
}

/** Saves the contact details that go on written documents. A field left empty is cleared. */
export async function saveContact(_: FormState, form: FormData): Promise<FormState> {
  const checked = check(contactForm, form)
  if (!checked.ok) return { errors: checked.errors }
  const { name, title, email, phone, address } = checked.values
  // Links are saved one row at a time, each the moment it changes, so this form keeps them as they are.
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

// A link is named by its address, as stored. A row from an old list may not look like a link, and can still
// be changed or removed.
const linkNamed = z.string().trim().min(1).max(2000)

/**
 * Adds a link to the user's list, from the Profile page or from a card in a chat, with its kind guessed and on
 * the resume. A link already there is left as it is, and both answer that it is saved.
 */
export async function addLink(_: FormState, form: FormData): Promise<FormState> {
  const checked = check(linkForm, form)
  if (!checked.ok) return { errors: checked.errors }
  await changeLinks([{ url: checked.values.url }])
  revalidatePath("/profile")
  return { saved: true }
}

/**
 * Changes a link's kind or whether it goes on the resume, at once. The row offers GitHub only for an address
 * that names an account, and `changeLinks` refuses it for any other.
 */
export async function changeLink(url: string, change: { kind?: LinkKind; onResume?: boolean }) {
  const { kind, onResume } = z
    .object({ kind: z.enum(linkKinds), onResume: z.boolean() })
    .partial()
    .parse(change)
  await changeLinks([{ url: linkNamed.parse(url), kind, onResume }])
  revalidatePath("/profile")
}

/**
 * The skill that reads a link of each kind, and what it is given. A LinkedIn profile is never fetched, so its
 * row is read from the PDF LinkedIn makes, whose text is passed in.
 */
function reader(link: Link, pdf?: ReadDocument) {
  switch (link.kind) {
    case "github":
      return { skill: "import_github", input: { username: githubUser(link.url) ?? link.url } }
    case "site":
      return { skill: "import_document", input: { name: link.url, url: link.url, origin: "chat" } }
    case "linkedin":
      return {
        skill: "import_document",
        input: { name: link.url, ...pdf, origin: "upload" },
      }
  }
}

/**
 * Reads one of the user's links in a new chat, named for it, which the page then opens: the request shows as
 * the user's message and what was saved as the agent's card. A LinkedIn row brings the PDF from LinkedIn's
 * "Save to PDF", read before anything is stored, so a file that cannot be read makes no chat.
 */
export async function readLink(url: string, form: FormData): Promise<Sent> {
  const named = linkNamed.safeParse(url)
  const links = (await getSetting("contact"))?.links ?? []
  const row = named.success ? links[sameLinkAt(links, named.data)] : undefined
  if (!row) return { error: "That link is no longer in your list." }
  // A LinkedIn profile the user calls a website is still never fetched, so it too is read from its PDF.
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
  const { skill, input } = reader(link, pdf)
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

/** Takes a link off the list. The facts it gave stay until the user removes them. */
export async function removeLink(url: string) {
  await changeLinks([{ url: linkNamed.parse(url), remove: true }])
  revalidatePath("/profile")
}

/** Makes a search, or replaces the titles, country and boards of the one with that name. */
export async function saveSearchForm(_: FormState, form: FormData): Promise<FormState> {
  const checked = check(searchForm, form)
  if (!checked.ok) return { errors: checked.errors }
  const { name, titles, country, sources } = checked.values
  // The form's rules do not know the boards, so the list is checked against them here.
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
