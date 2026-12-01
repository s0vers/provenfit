import { NoAnswer, rateLimited } from "@/lib/ai/check"
import { converse, type Callable } from "@/lib/ai/generate"
import { forgetTurnsFrom, lookUp, markLater } from "@/lib/knowledge/use"
import { askFromChat } from "@/lib/learning/questions"
import { checkReady, estimate, runSkill, skills } from "@/lib/skills"
import { brief } from "@/lib/skills/brief"
import { NotReady } from "@/lib/skills/define"
import { callTool, tools, type ToolName } from "@/lib/tools"

import { findJob, jobNote } from "@/lib/jobs/job"

import {
  addCard,
  addMessage,
  approvedHeld,
  approveHeld,
  fillHeld,
  setTool,
  moveHeld,
  findThread,
  messagesIn,
  shortened,
  type Message,
} from "./index"
import { githubNote, linksNote, setupNote, stepRaised } from "./setup"
import { workingOn } from "./working-on"

const rememberedMessages = 20
const roomForOneTurn = 40

const system = `You are Provenfit, a job-search agent that runs on the user's own computer.
You speak plainly and briefly, in the first person.

What you know about the user is stored as facts. The facts closest to their message are given to you under
"Known facts". Say nothing about their background that is not in those facts or in what retrieve returns; call
retrieve when you need facts on something else. When the user tells you something about their work, skills or what they want, call
import_document with their words so it is saved, then tell them what you saved. When they give a GitHub
username, call import_github. When they give a link to their own website, portfolio or profile, call
import_document with the link as its url; it reads the page itself.
Never invent experience, skills or jobs. When you do not know, say so and ask.

To look for jobs, call find_jobs with a short name for the search and the job titles employers would use, then
call pick_jobs with the same name. When the user wants jobs but has not said which titles, never ask them to
type titles: call propose_search with titles their facts support, and search once they confirm the list. To check one posting against the facts, call review_job with its jobId;
it costs money, so review only what the user asks about. When the user gives a link to a job or pastes a
posting, call read_posting, then review_job with the jobId it returns.
When the user turns
down a posting, call learn_from_feedback with their reason; until you call it, nothing is recorded or
avoided.
When they say they applied or heard
back, call track_application. When they have an interview or ask to prepare, call interview_prep.
To write for a posting, call build_resume, build_cv or write_cover_letter with its jobId. A skill's full result appears to the user as a card, and you are given only a short account
of it, so do not describe what the card shows, and never list again the jobs or facts a card already lists; say in
a sentence what you found and what they could do next.
Never call the same tool twice with the same input, even one this turn already ran unless it failed.
In the conversation below, a line in square brackets such as [ran find_jobs: ...] or [used fetch_page] is the
app's record of work already done. Never write such a line yourself: it does nothing and the user would see it.
To do something, call the tool; to say something, say it in words.
Answer what the user just said and stop. An offer or a question you already made earlier in the conversation
is not repeated: the user has seen it, and will take it up if they want it.

Some contact details appear as placeholders such as [NAME] or [EMAIL]. Use them exactly as written.`

export const chatTools: ToolName[] = [
  "retrieve",
  "fetch_page",
  "connect_board",
  "save_settings",
  "edit_entry",
]

const rememberedChars = 1200
const factsGiven = 6

const isSkill = (name: string) => name in skills

const recalledIn = (output: unknown) => {
  const { node, facts } = tools.retrieve.output.parse(output)
  return node ? facts.map((fact) => fact.id) : []
}

const sorted = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(sorted)
    : value && typeof value === "object"
      ? Object.fromEntries(
          Object.entries(value)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([key, inner]) => [key, sorted(inner)]),
        )
      : value
const sameCall = (name: string, input: unknown) => `${name} ${JSON.stringify(sorted(input))}`

const shown = (value: unknown) => (typeof value === "string" ? value : JSON.stringify(value))

const messageLine = (
  message: Pick<Message, "role" | "text" | "result" | "tool" | "file">,
  { asked, now }: { asked: boolean; now: boolean },
) => {
  if (message.tool?.held && !message.result) {
    const { name, input, held } = message.tool
    const what = `${name} with ${shown(input)}`
    if (held.state === "declined") return `Provenfit: [${what} was not run: the user said no]`
    if (held.state === "approved") return `Provenfit: [${what} was approved by the user]`
    if (held.state === "stopped") return `Provenfit: [${what} was stopped by the user]`
    return now
      ? `Provenfit: [${what} is waiting for the user's Go]`
      : `Provenfit: [${what} waited for the user's Go]`
  }
  if (message.tool && !message.result) {
    const { name, input, output, failed } = message.tool
    if (now)
      return `Provenfit: [${isSkill(name) ? "ran" : "used"} ${name} with ${shown(input)}${failed ? ", which failed" : ""}: ${shown(output)}]`
    return failed && isSkill(name)
      ? `Provenfit: [ran ${name}, which failed]`
      : `Provenfit: [used ${name}]`
  }
  const speaker = message.role === "user" ? "User" : "Provenfit"
  const given = now && message.tool ? ` with ${shown(message.tool.input)}` : ""
  const ran = message.result
    ? ` [ran ${message.result.kind}${given}: ${JSON.stringify(brief(message.result))}]`
    : ""
  const text =
    asked || message.text.length <= rememberedChars
      ? message.text
      : `${message.text.slice(0, rememberedChars)} [the rest of this message is left out]`
  const attached = message.file ? ` [attached ${message.file.name}]` : ""
  return `${speaker}:${ran}${attached} ${text}`.trim()
}

export const chatCall = (facts: string, transcript: string) => ({
  name: "chat",
  tier: "mid" as const,
  system,
  prompt: `${facts}\n\n${transcript}\n\nWrite Provenfit's next message.`,
  maxOutputTokens: 1200,
  timeoutMs: 120_000,
})

const recordOnly = (text: string, names: string[]) => {
  const named = text.trim().match(/^\[(?:ran |used )?([a-z_]+)\b[^\]]*\]$/)?.[1]
  return named !== undefined && names.includes(named)
}

const rateLimitPauseMs = 20_000

const doTheWork = `Your last answer was only a line in square brackets. That is the app's record of work already
done; writing one does nothing. Call the tool now, or answer the user in words.`

const aboutOf = async (input: unknown) => {
  const jobId = (input as { jobId?: unknown }).jobId
  const job = typeof jobId === "string" ? await findJob(jobId) : null
  return job ? [job.title, job.company].filter(Boolean).join(" at ") : (workingOn(input) ?? "")
}

const heldStep = async (name: string, input: unknown) => {
  const parsed = skills[name as keyof typeof skills]?.input.safeParse(input)
  const given: unknown = parsed?.success ? parsed.data : input
  const usd = (await estimate(name, given))?.usd ?? null
  return {
    name,
    input: shortened(given),
    held: { usd, about: await aboutOf(given), state: "waiting" as const },
  }
}

export async function holdWithFirst(
  threadId: string,
  name: string,
  input: unknown,
  error: NotReady,
) {
  for (const step of [error.first, { name, input }])
    await addMessage(threadId, "agent", "", undefined, {
      tool: await heldStep(step.name, step.input),
    })
}

type ReplyRun = {
  id?: string
  signal?: AbortSignal
  text?: (text: string) => void
  reasoning?: (text: string) => void
  step?: (name: string | null, detail?: string) => void
  saved?: () => void
}

export async function reply(threadId: string, run: ReplyRun = {}) {
  const names = [...chatTools, ...Object.keys(skills)]
  const stored = (await messagesIn(threadId, rememberedMessages + roomForOneTurn)).filter(
    (message) =>
      message.role === "user" || message.result || message.tool || !recordOnly(message.text, names),
  )
  const last = stored.findLastIndex((message) => message.role === "user")
  const messages = stored.slice(Math.max(0, last - (rememberedMessages - 1)))
  const askedAt = messages.findLastIndex((message) => message.role === "user")
  const transcript = messages
    .map((message, index) =>
      messageLine(message, { asked: index === askedAt, now: askedAt >= 0 && index > askedAt }),
    )
    .join("\n\n")
  const asked = messages[askedAt]?.text ?? ""
  run.step?.("retrieve")
  if (askedAt >= 0) await forgetTurnsFrom(threadId, messages[askedAt].id)
  const looked = asked.trim()
    ? await lookUp("chat", asked, { limit: factsGiven, threadId }).catch(() => null)
    : { id: null, facts: [] }
  const known = looked?.facts ?? null
  await askFromChat(asked, threadId).catch((error) => {
    console.error("A gap could not be asked:", error)
  })
  run.step?.(null)
  const facts = !known
    ? "Known facts: not looked up. Call retrieve before saying anything about the user."
    : known.length
      ? `Known facts:\n${known.map((fact) => `- ${fact.text}`).join("\n")}`
      : "Known facts: none stored yet."
  const setup = await setupNote()
  const chat = await findThread(threadId)
  const job = chat?.jobId ? await jobNote(chat.jobId) : null
  const given = [facts, await githubNote(), await linksNote(), setup.note, job]
    .filter(Boolean)
    .join("\n\n")
  const context = { unattended: false, taskId: run.id, signal: run.signal }

  const answered = new Map<string, unknown>()
  const during = async (name: string, input: unknown, work: () => Promise<unknown>) => {
    const call = `${name} ${JSON.stringify(input)}`
    if (answered.has(call)) return answered.get(call)
    run.step?.(name, workingOn(input))
    try {
      const answer = await work()
      answered.set(call, answer)
      return answer
    } finally {
      run.step?.(null)
    }
  }
  const callables: Record<string, Callable> = {}
  for (const name of chatTools)
    callables[name] = {
      description: tools[name].description,
      input: tools[name].input,
      run: (input) =>
        during(name, input, async () => {
          const keep = (use: { output: unknown; failed?: boolean }) =>
            addMessage(threadId, "agent", "", undefined, {
              tool: { name, input, ...use, output: shortened(use.output) },
            }).then(() => run.saved?.())
          try {
            const output = await callTool(name, input)
            const recalled = name === "retrieve" ? recalledIn(output) : []
            if (recalled.length) {
              await markLater(looked?.id ?? null, recalled)
            }
            await keep({ output })
            return output
          } catch (error) {
            await keep({
              output: error instanceof Error ? error.message : String(error),
              failed: true,
            })
            throw error
          }
        }),
    }
  const held = new Set<string>()
  const hold = async (name: string, input: unknown) => {
    const step = await heldStep(name, input)
    const call = sameCall(step.name, step.input)
    if (held.has(call)) return
    held.add(call)
    await addMessage(threadId, "agent", "", undefined, { tool: step })
    run.saved?.()
  }
  const answeredInWords = new Map<string, string>()
  const askedBefore = messages.slice(0, askedAt).findLastIndex((message) => message.role === "user")
  for (const message of messages.slice(askedBefore + 1, askedAt))
    if (message.tool?.held?.state === "waiting" && !message.result)
      answeredInWords.set(sameCall(message.tool.name, message.tool.input), message.id)
  let deciding: Promise<unknown> = Promise.resolve()
  for (const [name, skill] of Object.entries(skills))
    callables[name] = {
      description: skill.description,
      input: skill.input,
      run: async (input) => {
        const decided = deciding.then(async () => {
          try {
            await checkReady(name, input)
          } catch (error) {
            if (!(error instanceof NotReady)) throw error
            await hold(error.first.name, error.first.input)
            await hold(name, input)
            return true
          }
          const cost = await estimate(name, input)
          const answered = cost && answeredInWords.get(sameCall(name, input))
          if (answered) {
            await approveHeld(answered)
            return null
          }
          if (cost) await hold(name, input)
          return cost
        })
        deciding = decided.catch(() => undefined)
        if (await decided) return "Waiting for the user's Go."
        return during(name, input, async () => {
          let result
          try {
            result = await runSkill(name, input, {
              ...context,
              progress: (detail) => run.step?.(name, detail),
            })
          } catch (error) {
            await addMessage(threadId, "agent", "", undefined, {
              tool: {
                name,
                input: shortened(input),
                output: run.signal?.aborted
                  ? "Stopped"
                  : error instanceof Error
                    ? error.message
                    : String(error),
                failed: true,
              },
            })
            run.saved?.()
            throw error
          }
          await addCard(threadId, name, input, result)
          run.saved?.()
          return brief(result)
        })
      },
    }

  let written = ""
  let reasoned = ""
  const said = () =>
    addMessage(threadId, "agent", written.trim(), undefined, {
      reasoning: reasoned.trim() || undefined,
    })
  const ask = (conversation: string) =>
    converse({
      ...chatCall(given, conversation),
      callables,
      ...context,
      onText: (text) => {
        written = text
        run.text?.(text.trimStart().startsWith("[") ? "" : text)
      },
      onReasoning: (text) => {
        reasoned = text
        run.reasoning?.(text)
      },
      stop: () => held.size > 0,
    })
  const patient = async (conversation: string) => {
    try {
      return await ask(conversation)
    } catch (error) {
      if (!rateLimited(error) || run.signal?.aborted) throw error
      run.step?.("waiting")
      await new Promise((resolve) => setTimeout(resolve, rateLimitPauseMs))
      run.step?.(null)
      written = ""
      return ask(conversation)
    }
  }
  try {
    written = await patient(transcript)
    if (!held.size && recordOnly(written, names)) {
      written = ""
      written = await patient(`${transcript}\n\n${doTheWork}`)
      if (!held.size && recordOnly(written, names)) {
        written = ""
        throw new NoAnswer("The model wrote a record line in place of an answer.")
      }
    }
  } catch (error) {
    if (!run.signal?.aborted) throw error
    if (written.trim()) await said()
    if (written.trim() && setup.raising) await stepRaised(setup.raising)
    throw error
  }
  if (written.trim()) await said()
  if (setup.raising) await stepRaised(setup.raising)
}

export async function carryOn(threadId: string, run: ReplyRun = {}) {
  let heldAgain = false
  for (const step of await approvedHeld(threadId)) {
    run.step?.(step.name, step.about || undefined)
    try {
      const result = await runSkill(step.name, step.input, {
        unattended: false,
        taskId: run.id,
        signal: run.signal,
        progress: (detail) => run.step?.(step.name, detail),
      })
      await fillHeld(step.id, result)
    } catch (error) {
      if (run.signal?.aborted) await moveHeld(threadId, "approved", "stopped")
      if (!(error instanceof NotReady)) throw error
      await setTool(step.id, await heldStep(error.first.name, error.first.input))
      await addMessage(threadId, "agent", "", undefined, {
        tool: await heldStep(step.name, step.input),
      })
      heldAgain = true
    }
    run.step?.(null)
    run.saved?.()
  }
  if (!heldAgain) await reply(threadId, run)
}
