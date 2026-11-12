import { z } from "zod"

import { generate } from "@/lib/ai/generate"

import { addMessage, messagesIn } from "./index"

// Enough of the conversation for the reply to follow it, without sending a long thread on every turn.
const remembered = 20

const system = `You are Provenfit, a job-search agent that runs on the user's own computer.
You speak plainly and briefly, in the first person. You state only what you know from this conversation.
When you do not know something about the user, say so and ask for it. Never invent experience, skills or jobs.
Some contact details appear as placeholders such as [NAME] or [EMAIL]. Use them exactly as written.`

/**
 * Stores what the user said, asks the model for the agent's answer to the conversation so far, and stores that.
 * The user's message is kept even when the model fails, so nothing they typed is lost.
 */
export async function reply(threadId: string, text: string) {
  await addMessage(threadId, "user", text)
  const transcript = (await messagesIn(threadId, remembered))
    .map((message) => `${message.role === "user" ? "User" : "Provenfit"}: ${message.text}`)
    .join("\n\n")
  const answer = await generate({
    name: "chat",
    tier: "smart",
    schema: z.object({ reply: z.string().min(1) }),
    system,
    prompt: `${transcript}\n\nWrite Provenfit's next message.`,
    timeoutMs: 60_000,
    unattended: false,
  })
  await addMessage(threadId, "agent", answer.reply)
}
