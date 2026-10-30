"use client"

import { useEffect, useRef, useState } from "react"
import {
  ArrowUpIcon,
  CheckIcon,
  HistoryIcon,
  ScanSearchIcon,
  SquareIcon,
  SquarePenIcon,
  Trash2Icon,
} from "lucide-react"

import { BrandMark } from "@/components/brand"
import { applyEvent } from "@/components/profile/chat/chat-events"
import { MessageList } from "@/components/profile/chat/message-list"
import { SearchTest } from "@/components/profile/search-test"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "@/components/ui/input-group"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import {
  type ChatConversation,
  type ChatEvent,
  type ChatMessage,
} from "@/lib/chat-types"
import type { Chunk } from "@/lib/domain"
import { formatDate } from "@/lib/format"
import { readNdjson } from "@/lib/ndjson"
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
  const [past, setPast] = useState<ChatConversation[] | null | "failed">(null)
  const [searching, setSearching] = useState(false)
  const textarea = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (focusSignal) textarea.current?.focus()
  }, [focusSignal])

  async function send(text: string) {
    const message = text.trim()
    if (!message || pending || !ready) return
    const replyId = `a-${Date.now()}`
    setMessages((m) => [
      ...m,
      {
        id: `u-${Date.now()}`,
        role: "user",
        parts: [{ type: "text", text: message }],
      },
      { id: replyId, role: "assistant", parts: [] },
    ])
    onInput("")
    setPending(true)
    const run = new AbortController()
    setController(run)
    const update = (event: ChatEvent) =>
      setMessages((m) =>
        m.map((msg) =>
          msg.id === replyId
            ? { ...msg, parts: applyEvent(msg.parts, event) }
            : msg
        )
      )
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message,
          conversationId: conversation?.id ?? null,
        }),
        signal: run.signal,
      })
      if (!response.ok || !response.body) {
        const data = await response.json().catch(() => ({}))
        throw new Error(
          data.error ?? `The chat failed with HTTP ${response.status}`
        )
      }
      await readNdjson(
        response,
        (raw) => {
          const event = raw as ChatEvent
          if (event.type === "conversation")
            setConversation({
              id: event.id,
              title: event.title,
              updatedAt: new Date().toISOString(),
            })
          update(event)
          if (event.type === "tool-result" && event.changes?.length) onChanged()
        },
        run.signal
      )
    } catch (error) {
      if (run.signal.aborted)
        update({
          type: "text",
          text: "\n\n_Stopped. Changes made before you stopped are kept._",
        })
      else update({ type: "error", message: (error as Error).message })
    } finally {
      setPending(false)
      setController(null)
      textarea.current?.focus()
    }
  }

  function startNew() {
    setMessages([])
    setConversation(null)
    textarea.current?.focus()
  }

  async function open(next: ChatConversation) {
    try {
      const response = await fetch(
        `/api/chat?id=${encodeURIComponent(next.id)}`
      )
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      setMessages(await response.json())
      setConversation(next)
    } catch {
      toast.add({ title: "Could not open that conversation", type: "error" })
    }
  }

  async function remove() {
    if (
      !conversation ||
      !window.confirm("Delete this conversation? Your facts stay as they are.")
    )
      return
    try {
      const response = await fetch(
        `/api/chat?id=${encodeURIComponent(conversation.id)}`,
        { method: "DELETE" }
      )
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
    } catch {
      return toast.add({
        title: "Could not delete the conversation",
        type: "error",
      })
    }
    startNew()
  }

  return (
    <section
      aria-label="Chat with Provenfit"
      className={cn(
        "flex h-full min-h-0 flex-col overflow-hidden bg-card",
        framed &&
          "rounded-2xl border shadow-[0_1px_2px_oklch(0_0_0/0.04),0_12px_32px_-16px_oklch(0_0_0/0.14)]"
      )}
    >
      <header className="flex items-center gap-3 border-b px-4 py-3">
        <span className="flex size-9 items-center justify-center rounded-xl bg-signal/25">
          <BrandMark className="size-5" />
        </span>
        <h2 className="min-w-0 flex-1 truncate text-sm font-semibold">
          {searching
            ? "Search test"
            : (conversation?.title ?? "New conversation")}
        </h2>
        <div className="flex shrink-0 items-center">
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant={searching ? "secondary" : "ghost"}
                  size="icon-sm"
                  onClick={() => setSearching((v) => !v)}
                  disabled={!ready}
                  aria-pressed={searching}
                  aria-label="Search test"
                />
              }
            >
              <ScanSearchIcon />
            </TooltipTrigger>
            <TooltipContent>
              {searching ? "Back to the conversation" : "Search test"}
            </TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={startNew}
                  disabled={searching || pending || messages.length === 0}
                  aria-label="New conversation"
                />
              }
            >
              <SquarePenIcon />
            </TooltipTrigger>
            <TooltipContent>New conversation</TooltipContent>
          </Tooltip>
          <DropdownMenu
            onOpenChange={(isOpen) => {
              if (!isOpen) return
              fetch("/api/chat/conversations")
                .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
                .then(setPast)
                .catch(() => setPast("failed"))
            }}
          >
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  disabled={searching || pending}
                  aria-label="Past conversations"
                />
              }
            >
              <HistoryIcon />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-80 w-72">
              <DropdownMenuGroup>
                <DropdownMenuLabel>Past conversations</DropdownMenuLabel>
                {past === null ? (
                  <p className="flex items-center gap-2 px-2 py-1.5 text-sm text-muted-foreground">
                    <Spinner /> Loading
                  </p>
                ) : past === "failed" ? (
                  <p className="px-2 py-1.5 text-sm text-destructive">
                    Could not load past conversations.
                  </p>
                ) : past.length === 0 ? (
                  <p className="px-2 py-1.5 text-sm text-muted-foreground">
                    No earlier conversations yet.
                  </p>
                ) : (
                  past.map((c) => (
                    <DropdownMenuItem
                      key={c.id}
                      onClick={() => open(c)}
                      className="items-start gap-2"
                    >
                      {c.id === conversation?.id ? (
                        <CheckIcon className="mt-0.5" />
                      ) : (
                        <span className="size-4 shrink-0" />
                      )}
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate">{c.title}</span>
                        <span className="text-xs text-muted-foreground">
                          {formatDate(c.updatedAt)}
                        </span>
                      </span>
                    </DropdownMenuItem>
                  ))
                )}
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          {conversation && !searching && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={remove}
                    disabled={pending}
                    aria-label="Delete this conversation"
                  />
                }
              >
                <Trash2Icon />
              </TooltipTrigger>
              <TooltipContent>Delete this conversation</TooltipContent>
            </Tooltip>
          )}
        </div>
      </header>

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

          <form
            className="p-3 pt-0"
            onSubmit={(e) => {
              e.preventDefault()
              void send(input)
            }}
          >
            <InputGroup
              className={cn(
                "rounded-2xl bg-background shadow-[0_1px_2px_oklch(0_0_0/0.05),0_4px_12px_-6px_oklch(0_0_0/0.08)] dark:bg-input/30",
                "has-[[data-slot=input-group-control]:focus-visible]:border-signal-ink/60 has-[[data-slot=input-group-control]:focus-visible]:ring-signal/30"
              )}
            >
              <InputGroupTextarea
                ref={textarea}
                value={input}
                onChange={(e) => onInput(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing
                  ) {
                    e.preventDefault()
                    e.currentTarget.form?.requestSubmit()
                  }
                }}
                placeholder={
                  ready
                    ? "Ask a question, or tell Provenfit what changed"
                    : "Add a resume first"
                }
                aria-label="Message"
                disabled={!ready}
                rows={2}
                className="max-h-48 min-h-14 px-4 pt-3 text-base md:text-[0.9375rem]"
              />
              <InputGroupAddon
                align="block-end"
                className="justify-end px-3 pb-2.5"
              >
                {pending ? (
                  <InputGroupButton
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    className="ml-auto size-8 rounded-xl"
                    onClick={() => controller?.abort()}
                    aria-label="Stop"
                  >
                    <SquareIcon className="size-3 fill-current" />
                  </InputGroupButton>
                ) : (
                  <InputGroupButton
                    type="submit"
                    variant="signal"
                    size="icon-sm"
                    className="ml-auto size-8 rounded-xl"
                    disabled={!ready || !input.trim()}
                    aria-label="Send"
                    aria-keyshortcuts="Enter"
                  >
                    <ArrowUpIcon className="size-4" />
                  </InputGroupButton>
                )}
              </InputGroupAddon>
            </InputGroup>
          </form>
        </>
      )}
    </section>
  )
}
