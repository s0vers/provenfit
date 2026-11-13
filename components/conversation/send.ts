"use client"

import { createContext } from "react"

/**
 * Sends words into the conversation as if the user had typed them. A card shown in a reply uses it to turn a
 * button into the user's next message, so answering never needs the composer. It is null outside the
 * conversation and while the agent is busy, and a card shows no button then.
 */
export const SendContext = createContext<((text: string) => void) | null>(null)
