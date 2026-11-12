import { converse, type Callable } from "@/lib/ai/generate"
import { runSkill, skills } from "@/lib/skills"
import type { SkillResult } from "@/lib/skills/results"
import { callTool, tools, type ToolName } from "@/lib/tools"

import { addMessage, messagesIn } from "./index"

// Enough of the conversation for the reply to follow it, without sending a long thread on every turn.
const remembered = 20

const system = `You are Provenfit, a job-search agent that runs on the user's own computer.
You speak plainly and briefly, in the first person.

What you know about the user is stored as facts. Before you say anything about their background, call retrieve
and use only what it returns. When the user tells you something about their work, skills or what they want, call
import_document with their words so it is saved, then tell them what you saved. When they give a GitHub
username, call import_github.
Never invent experience, skills or jobs. When you do not know, say so and ask.

To look for jobs, call find_jobs with a short name for the search and the job titles employers would use, then
call pick_jobs with the same name. To check one posting against the facts, call review_job with its jobId
and the search name; it costs money, so review only what the user asks about. When the user gives a link to a
job or pastes a posting, call read_posting, then review_job with the jobId and search it returns.
When the user says a
posting is not a fit, call learn_from_feedback with their reason in their own words.
When they say they applied or heard
back, call track_application. When they have an interview or ask to prepare, call interview_prep.
To write for a posting, call build_resume, build_cv or write_cover_letter with its jobId and the
search name. The results appear to the user as cards, so do not repeat their contents;
say in a sentence what you found and what they could do next.

Some contact details appear as placeholders such as [NAME] or [EMAIL]. Use them exactly as written.`

// The tools a conversation may use. ingest and save_jobs are left out: skills call those after checking the input.
const chatTools: ToolName[] = [
  "retrieve",
  "fetch_page",
  "scrape",
  "search_jobs",
  "connect_board",
  "make_pdf",
]

const messageLine = (message: { role: string; text: string; result: SkillResult | null }) => {
  const speaker = message.role === "user" ? "User" : "Provenfit"
  const ran = message.result ? ` [ran ${message.result.kind}]` : ""
  return `${speaker}:${ran} ${message.text}`.trim()
}

/**
 * Stores what the user said, asks the model for the agent's answer with the tools and skills it may call, and
 * stores that. A skill's result is stored as its own message, so its card shows where it happened. The user's
 * message is kept even when the model fails, so nothing they typed is lost.
 */
export async function reply(threadId: string, text: string) {
  await addMessage(threadId, "user", text)
  const transcript = (await messagesIn(threadId, remembered)).map(messageLine).join("\n\n")

  const results: SkillResult[] = []
  const callables: Record<string, Callable> = {}
  for (const name of chatTools)
    callables[name] = {
      description: tools[name].description,
      input: tools[name].input,
      run: (input) => callTool(name, input),
    }
  for (const [name, skill] of Object.entries(skills))
    callables[name] = {
      description: skill.description,
      input: skill.input,
      run: async (input) => {
        const result = await runSkill(name, input, { unattended: false })
        results.push(result)
        return result
      },
    }

  const answer = await converse({
    name: "chat",
    tier: "smart",
    system,
    prompt: `${transcript}\n\nWrite Provenfit's next message.`,
    callables,
    timeoutMs: 120_000,
    unattended: false,
  })
  for (const result of results) await addMessage(threadId, "agent", "", result)
  if (answer.trim()) await addMessage(threadId, "agent", answer.trim())
}
