"use client"

import { useEffect, useRef, useState } from "react"

import { ChatHeader } from "@/components/profile/chat/chat-header"
import { Composer } from "@/components/profile/chat/composer"
import { MessageList } from "@/components/profile/chat/message-list"
import { useConversation } from "@/components/profile/chat/use-conversation"
import { SearchTest } from "@/components/profile/search-test"
import type { ChatConversation, ChatMessage } from "@/lib/chat-types"
import type { Chunk } from "@/lib/domain"
import { cn } from "@/lib/utils"

/**
 * Talk to the knowledge base: ask what it knows, or tell it what changed. Every edit shows as a card with
 * the text before and after and an Undo, and facts waiting on a decision sit in a banner at the top.
 */
export function KnowledgeChat({
  messages,
  setMessages,
  conversation,
  setConversation,
  ready,
  name,
  facts,
  input,
  onInput,
  focusSignal,
  onChanged,
  framed = true,
  pending,
  setPending,
  controller,
  setController,
}: {
  /** Owned by the page, so the desktop rail and the mobile drawer show one conversation. */
  messages: ChatMessage[]
  setMessages: React.Dispatch<React.SetStateAction<ChatMessage[]>>
  /** The open conversation; null until the first message of a new one creates it. */
  conversation: ChatConversation | null
  setConversation: (conversation: ChatConversation | null) => void
  ready: boolean
  name: string
  facts: Chunk[]
  input: string
  onInput: (value: string) => void
  focusSignal: number
  onChanged: () => void
  /** False inside a drawer, which already draws its own edge. */
  framed?: boolean
  /** Shared by every instance, so a drawer closing mid-reply does not orphan the run. */
  pending: boolean
  setPending: (pending: boolean) => void
  controller: AbortController | null
  setController: (controller: AbortController | null) => void
}) {
  const [searching, setSearching] = useState(false)
  const textarea = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (focusSignal) textarea.current?.focus()
  }, [focusSignal])

  const { send, startNew, open, remove } = useConversation({
    setMessages,
    conversation,
    setConversation,
    ready,
    pending,
    setPending,
    setController,
    onInput,
    onChanged,
    focus: () => textarea.current?.focus(),
  })

  return (
    <section
      aria-label="Chat with Provenfit"
      className={cn(
        "flex h-full min-h-0 flex-col overflow-hidden bg-card",
        framed &&
          "rounded-2xl border shadow-[0_1px_2px_oklch(0_0_0/0.04),0_12px_32px_-16px_oklch(0_0_0/0.14)]"
      )}
    >
      <ChatHeader
        conversation={conversation}
        searching={searching}
        toggleSearch={() => setSearching((v) => !v)}
        ready={ready}
        pending={pending}
        empty={messages.length === 0}
        startNew={startNew}
        open={open}
        remove={remove}
      />

      {searching ? (
        <SearchTest facts={facts} />
      ) : (
        <>
          <MessageList
            messages={messages}
            ready={ready}
            name={name}
            pending={pending}
            onChanged={onChanged}
            onExample={(text) => {
              onInput(text)
              textarea.current?.focus()
            }}
          />

          <Composer
            ref={textarea}
            input={input}
            onInput={onInput}
            onSend={() => void send(input)}
            onStop={() => controller?.abort()}
            ready={ready}
            pending={pending}
          />
        </>
      )}
    </section>
  )
}
