import { NoAnswer, rateLimited } from "@/lib/ai/check"
import { converse, type Callable } from "@/lib/ai/generate"
import { route } from "@/lib/knowledge/route"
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
  findThread,
  messagesIn,
  shortened,
  type Message,
} from "./index"
import { githubNote, linksNote, setupNote, stepRaised } from "./setup"
import { workingOn } from "./working-on"

// Enough of the conversation for the reply to follow it, without sending a long thread on every turn.
const remembered = 20
// Room for what one turn stores after the user's message: a step per call, a few calls a round, six rounds.
const turnMessages = 40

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
When the user says a
posting is not a fit, call learn_from_feedback with their reason in their own words.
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

// The tools a conversation may use, kept to what no skill already does for it, because the whole list is sent
// again on every round. ingest and save_jobs are for skills, which check the input first. scrape and
// search_jobs are what read_posting and find_jobs do, and a written document's card already links its PDF.
export const chatTools: ToolName[] = ["retrieve", "fetch_page", "connect_board", "save_settings"]

// A pasted posting or resume is acted on in the turn it arrives. After that the conversation only needs to
// remember that it was said, not carry all of it into every later turn.
const rememberedChars = 1200
// The facts put in front of the model before it writes, so an ordinary question needs no round to look them up.
const factsGiven = 6

const isSkill = (name: string) => name in skills

// The same call however its input's keys are ordered: an input read back from storage has its keys sorted.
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

/**
 * One message as the model reads it. `asked` is the user's last message, which is never cut. `now` is work this
 * turn already did after it, as when a turn is taken again from where it stopped: it is shown with what each
 * step was given and what it found, so the model uses it and does not ask for it again. Earlier turns only need
 * to know a step ran.
 */
const messageLine = (
  message: Pick<Message, "role" | "text" | "result" | "tool" | "file">,
  { asked, now }: { asked: boolean; now: boolean },
) => {
  // A step that could not run says what it needed, so the model offers that and does not try it again.
  if (message.tool?.needs && !message.result)
    return `Provenfit: [${message.tool.name} could not run: ${shown(message.tool.output)} It needs ${message.tool.needs.name} first]`
  // A paid step that waited for the user's Go says what became of it, so it is not asked for as if new.
  if (message.tool?.held && !message.result) {
    const { name, input, held } = message.tool
    const what = `${name} with ${shown(input)}`
    if (held.state === "declined") return `Provenfit: [${what} was not run: the user said no]`
    if (held.state === "approved") return `Provenfit: [${what} was approved by the user]`
    return now
      ? `Provenfit: [${what} is waiting for the user's Go]`
      : `Provenfit: [${what} waited for the user's Go]`
  }
  // A card keeps its skill's input under `tool` too, and is read back as the skill it ran.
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
  // The document itself is read by import_document; the model only needs to know one came with the words.
  const attached = message.file ? ` [attached ${message.file.name}]` : ""
  return `${speaker}:${ran}${attached} ${text}`.trim()
}

/**
 * What the model is asked for one turn: the instructions, then the facts and the conversation so far. The
 * conversation chooses which skill to run and says a sentence about it. The skills do the reading and writing
 * on tiers of their own, so the middle tier is enough here and is sent on every message.
 */
export const chatCall = (facts: string, transcript: string) => ({
  name: "chat",
  tier: "mid" as const,
  system,
  prompt: `${facts}\n\n${transcript}\n\nWrite Provenfit's next message.`,
  maxOutputTokens: 1200,
  timeoutMs: 120_000,
})

/**
 * Whether what the model wrote is only a record line such as `[import_document: {"saved":8}]`. The
 * conversation it is given marks past work that way, and a model sometimes writes the mark in place of
 * calling the tool: nothing was done, and the line means nothing to the user.
 */
const recordOnly = (text: string, names: string[]) => {
  const named = text.trim().match(/^\[(?:ran |used )?([a-z_]+)\b[^\]]*\]$/)?.[1]
  return named !== undefined && names.includes(named)
}

// How long a provider that is turning requests down is left alone before the one second try.
const rateLimitPauseMs = 20_000

const doTheWork = `Your last answer was only a line in square brackets. That is the app's record of work already
done; writing one does nothing. Call the tool now, or answer the user in words.`

/** What a step is for, as the user knows it: for a job, "Title at Company". */
const aboutOf = async (input: unknown) => {
  const jobId = (input as { jobId?: unknown }).jobId
  const job = typeof jobId === "string" ? await findJob(jobId) : null
  return job ? [job.title, job.company].filter(Boolean).join(" at ") : (workingOn(input) ?? "")
}

/** A step that cannot run yet as it is stored: why, and the step it needs, offered to the user as a button. */
const notReadyStep = async (name: string, input: unknown, error: NotReady) => ({
  name,
  input: shortened(input),
  output: error.message,
  failed: true,
  needs: { name: error.needs, about: await aboutOf(input) },
})

/**
 * Keeps a step that cannot run yet as one that says why, with the step it needs offered as a button. It is not
 * the turn failing: running it again would fail the same way, and the step it needs is the way on.
 */
export async function addNotReady(threadId: string, name: string, input: unknown, error: NotReady) {
  await addMessage(threadId, "agent", "", undefined, {
    tool: await notReadyStep(name, input, error),
  })
}

/** How a reply reports while it is being written, and how it is told to stop. A task provides all of it. */
type ReplyRun = {
  /** The task the reply runs in, so what it spends is recorded under it. */
  id?: string
  signal?: AbortSignal
  text?: (text: string) => void
  reasoning?: (text: string) => void
  step?: (name: string | null, detail?: string) => void
  saved?: () => void
}

/**
 * Asks the model for the agent's answer to the conversation as it stands, with the tools and skills it may
 * call, and stores it. A skill's result is stored as its own message the moment the skill finishes, so its card
 * shows where it happened and is kept even if the rest of the reply fails. A reply the user stops keeps what
 * was written so far.
 */
export async function reply(threadId: string, run: ReplyRun = {}) {
  const names = [...chatTools, ...Object.keys(skills)]
  // A record line an earlier reply wrote in place of an answer is left out: read back, it looks like work
  // that was done, and the model then tells the user it was.
  const stored = (await messagesIn(threadId, remembered + turnMessages)).filter(
    (message) =>
      message.role === "user" || message.result || message.tool || !recordOnly(message.text, names),
  )
  // The window is counted back from the user's last message, so the work a stopped turn left after it never
  // pushes that message out.
  const last = stored.findLastIndex((message) => message.role === "user")
  const messages = stored.slice(Math.max(0, last - (remembered - 1)))
  const askedAt = messages.findLastIndex((message) => message.role === "user")
  const transcript = messages
    .map((message, index) =>
      messageLine(message, { asked: index === askedAt, now: askedAt >= 0 && index > askedAt }),
    )
    .join("\n\n")
  const asked = messages[askedAt]?.text ?? ""
  // Found on this machine, so it costs nothing, and it saves the model a round spent asking for the same.
  // The first lookup after a start loads the embedding model, which takes seconds, so the user is told what is
  // happening. If the lookup fails the reply still goes ahead: the model can ask for facts itself.
  run.step?.("retrieve")
  const known = asked.trim() ? await route(asked, { limit: factsGiven }).catch(() => null) : []
  run.step?.(null)
  const facts = !known
    ? "Known facts: not looked up. Call retrieve before saying anything about the user."
    : known.length
      ? `Known facts:\n${known.map((fact) => `- ${fact.text}`).join("\n")}`
      : "Known facts: none stored yet."
  // While a new user is getting started, the model is told which steps are still open. It goes with the
  // facts, not in the instructions, so the instructions stay the same on every turn and stay cached.
  const setup = await setupNote()
  // A job's chat is told which job it is about. It goes beside the facts, like the setup note, so the
  // instructions and the tool list stay the same in every chat and stay cached.
  const chat = await findThread(threadId)
  const job = chat?.jobId ? await jobNote(chat.jobId) : null
  const given = [facts, await githubNote(), await linksNote(), setup.note, job]
    .filter(Boolean)
    .join("\n\n")
  const context = { unattended: false, taskId: run.id, signal: run.signal }

  // A model that loses its place asks for the same thing again. The first answer is given back, not paid for
  // twice, and nothing that changes the user's data runs a second time.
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
          // Each tool the agent uses is kept with the conversation, so the user can open it and see what was
          // asked and what came back. What is kept is cut short: a fetched page can be twenty thousand characters.
          const keep = (use: { output: unknown; failed?: boolean }) =>
            addMessage(threadId, "agent", "", undefined, {
              tool: { name, input, ...use, output: shortened(use.output) },
            }).then(() => run.saved?.())
          try {
            const output = await callTool(name, input)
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
  // A paid step, such as writing a resume, is not run but held, with what it will cost, until the user says go.
  // Every paid step the model asks for in one round is held together, and the reply ends with that round.
  const held = new Set<string>()
  const hold = async (name: string, input: unknown, usd: number | null) => {
    const call = `${name} ${JSON.stringify(input)}`
    if (held.has(call)) return
    held.add(call)
    const about = await aboutOf(input)
    await addMessage(threadId, "agent", "", undefined, {
      tool: { name, input: shortened(input), held: { usd, about, state: "waiting" } },
    })
    run.saved?.()
  }
  // A step that cannot run yet ends the turn too: what it needs is the user's to start, with the button offered.
  let notReady = false
  const stopAt = async (name: string, input: unknown, error: NotReady) => {
    notReady = true
    await addNotReady(threadId, name, input, error)
    run.saved?.()
    return `Not run: ${error.message} The user is offered ${error.needs}.`
  }
  const paused = () => held.size > 0 || notReady
  // A step the last turn stopped at, which the user answered in words rather than with Go, runs when this turn
  // asks for it again with the same input: they saw its cost and said something that led back to it. It is
  // marked approved, so the history stays true.
  const answeredInWords = new Map<string, string>()
  const askedBefore = messages.slice(0, askedAt).findLastIndex((message) => message.role === "user")
  for (const message of messages.slice(askedBefore + 1, askedAt))
    if (message.tool?.held?.state === "waiting" && !message.result)
      answeredInWords.set(sameCall(message.tool.name, message.tool.input), message.id)
  // The calls of one round start together. Whether each waits is decided one at a time, in the order the model
  // asked, so the card lists them in that order.
  let deciding: Promise<unknown> = Promise.resolve()
  for (const [name, skill] of Object.entries(skills))
    callables[name] = {
      description: skill.description,
      input: skill.input,
      run: async (input) => {
        const decided = deciding.then(async () => {
          // Asked before any Go: a cost is never put to the user for a step that would only fail.
          await checkReady(name, input)
          const cost = await estimate(name, input)
          const answered = cost && answeredInWords.get(sameCall(name, input))
          if (answered) {
            await approveHeld(answered)
            return null
          }
          if (cost) await hold(name, input, cost.usd)
          return cost
        })
        deciding = decided.catch(() => undefined)
        try {
          if (await decided) return "Waiting for the user's Go."
        } catch (error) {
          if (error instanceof NotReady) return stopAt(name, input, error)
          throw error
        }
        return during(name, input, async () => {
          // A skill with many parts says which one it is on, and the step shown to the user follows it.
          let result
          try {
            result = await runSkill(name, input, {
              ...context,
              progress: (detail) => run.step?.(name, detail),
            })
          } catch (error) {
            if (error instanceof NotReady) return stopAt(name, input, error)
            // Kept as a failed step that says why, so the turn shows which skill failed, and a turn taken
            // again from here runs it again.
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
        // A record line is never shown, not even while it is being written.
        run.text?.(text.trimStart().startsWith("[") ? "" : text)
      },
      onReasoning: (text) => {
        reasoned = text
        run.reasoning?.(text)
      },
      stop: paused,
    })
  // A provider that turns the request down for being one too many is asked once more after a pause. What the
  // turn already did is answered from the first time, so nothing is read or paid for twice.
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
    // Asked once more, told what went wrong. If it does the same again the turn fails and says so, which is
    // better than showing the line as the agent's answer.
    // A reply that ended on a held step, or one that could not run, has said all it will until the user answers.
    if (!paused() && recordOnly(written, names)) {
      written = ""
      written = await patient(`${transcript}\n\n${doTheWork}`)
      // A reply that ended on a held step, or one that could not run, has said all it will until the user answers.
      if (!paused() && recordOnly(written, names)) {
        written = ""
        throw new NoAnswer("The model wrote a record line in place of an answer.")
      }
    }
  } catch (error) {
    if (!run.signal?.aborted) throw error
    if (written.trim()) await said()
    // What was written before the stop is kept and shown, and may already have brought the step up.
    if (written.trim() && setup.raising) await stepRaised(setup.raising)
    throw error
  }
  if (written.trim()) await said()
  if (setup.raising) await stepRaised(setup.raising)
}

/**
 * Goes on with a turn from where it got to: first the paid steps the user said go to, each run with the input it
 * was held with and its card put where it waited, then the reply, which is shown that work and finishes the
 * turn. Running a step the user approved needs no model to ask for it again. A Go cut off by a failure or a
 * restart is finished the same way, from Try again from here or Continue.
 */
export async function carryOn(threadId: string, run: ReplyRun = {}) {
  // A step that turns out not to be ready, as when it was held before the check existed, says what it needs
  // where it waited. That card is the turn's answer: a model asked to finish it would only ask for the step again.
  let notReady = false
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
      if (!(error instanceof NotReady)) throw error
      await setTool(step.id, await notReadyStep(step.name, step.input, error))
      notReady = true
    }
    run.step?.(null)
    run.saved?.()
  }
  if (!notReady) await reply(threadId, run)
}
