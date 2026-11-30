"use client"

import { createContext } from "react"

import type { Sent } from "@/app/actions"

export type Chat = {
  say: (text: string) => void
  run: (shown: string, start: (chat: string | null) => Promise<Sent>) => void
  act: (start: (chat: string | null) => Promise<Sent>) => void
}

export const SendContext = createContext<Chat | null>(null)

export const ChatJob = createContext<{ jobId: string | null; chat: string | null } | null>(null)
