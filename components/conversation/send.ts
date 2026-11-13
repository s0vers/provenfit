"use client"

import { createContext } from "react"

import type { Sent } from "@/app/actions"

/**
 * How a card shown in a reply acts in the conversation, so answering never needs the composer. It is null
 * outside the conversation and while the agent is busy, and a card then falls back or shows no button.
 */
export type Chat = {
  /** Sends words as the user's next message, to be answered like any other. */
  say: (text: string) => void
  /**
   * Starts work the server already knows how to do, showing `shown` as what the user asked for. A button that
   * names a job and a skill has nothing for a model to decide, so it does not wait for one. `start` is given
   * the chat it is in, so a card never needs to know which chat that is.
   */
  run: (shown: string, start: (chat: string | null) => Promise<Sent>) => void
}

export const SendContext = createContext<Chat | null>(null)

/**
 * Inside a conversation, the job it is about, or null for any other chat. It is null outside a conversation,
 * which is how a job's buttons know they are on a page, even while a busy chat has nothing to send with.
 */
export const ChatJob = createContext<{ jobId: string | null } | null>(null)
