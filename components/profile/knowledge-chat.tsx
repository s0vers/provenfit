"use client"

import { useEffect, useRef, useState } from "react"
import {
  ArrowUpIcon,
  CheckIcon,
  ChevronDownIcon,
  CircleAlertIcon,
  CircleHelpIcon,
  HistoryIcon,
  ScanSearchIcon,
  SearchIcon,
  SquareIcon,
  SquarePenIcon,
  Trash2Icon,
} from "lucide-react"

import {
  Conversation,
  ConversationContent,
  ConversationEmptyState,
  ConversationScrollButton,
} from "@/components/ai-elements/conversation"
import {
  Message,
  MessageContent,
  MessageResponse,
} from "@/components/ai-elements/message"
import { Suggestion } from "@/components/ai-elements/suggestion"
import { BrandMark } from "@/components/brand"
import { ChangeCard } from "@/components/profile/fact-actions"
import { SearchTest } from "@/components/profile/search-test"
import { Button } from "@/components/ui/button"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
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
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import {
  toolLabels,
  type ChatConversation,
  type ChatEvent,
  type ChatMessage,
  type ChatPart,
} from "@/lib/chat-types"
import type { Chunk } from "@/lib/domain"
import { formatDate } from "@/lib/format"
import { readNdjson } from "@/lib/ndjson"
import { cn } from "@/lib/utils"

type ToolPart = Extract<ChatPart, { type: "tool" }>
type Segment =
  | { kind: "text"; text: string; key: string }
  | { kind: "activity"; parts: ToolPart[]; key: string }

const readTools = new Set(["search_facts", "list_facts", "fact_history"])

const examples = [
  { label: "Ask", text: "Where have I already applied?" },
  {
    label: "Tell",
    text: "I also built a mobile app with React Native.",
  },
  {
    label: "Fix",
    text: "My start date at Acme is January 2026, not 2025.",
  },
]

const steps = [
  [
    "Facts, not a document",
    "Provenfit keeps what it knows as single facts, each with where it came from.",
  ],
  ["Ask", "It searches your facts and answers only from them."],
  [
    "Tell",
    "It changes only the facts involved. Every change appears as a card you can undo.",
  ],
  [
    "Review",
    "Conflicts, guesses, and outdated details are never claimed in an application until you confirm them.",
  ],
  [
    "Sources and history",
    "Resumes and notes merge in under Sources. History keeps every version.",
  ],
] as const

function applyEvent(parts: ChatPart[], event: ChatEvent): ChatPart[] {
  if (event.type === "text") {
    const last = parts.at(-1)
    return last?.type === "text"
      ? [...parts.slice(0, -1), { ...last, text: last.text + event.text }]
      : [...parts, { type: "text", text: event.text }]
  }
  if (event.type === "tool-call")
    return [
      ...parts,
      {
        type: "tool",
        id: event.id,
        name: event.name,
        input: event.input,
        state: "running",
      },
    ]
  if (event.type === "tool-result") {
    return parts.map((p) =>
      p.type === "tool" && p.id === event.id
        ? {
            ...p,
            state: event.ok ? "done" : "error",
            output: event.output,
            changes: event.changes,
          }
        : p
    )
  }
  if (event.type === "error")
    return [...parts, { type: "text", text: `**Stopped.** ${event.message}` }]
  return parts
}

/** Consecutive tool calls read as one block of activity between the reply's paragraphs. */
function segments(parts: ChatPart[]): Segment[] {
  const out: Segment[] = []
  parts.forEach((part, i) => {
    const last = out.at(-1)
    if (part.type === "text")
      out.push({ kind: "text", text: part.text, key: `t${i}` })
    else if (last?.kind === "activity") last.parts.push(part)
    else out.push({ kind: "activity", parts: [part], key: part.id })
  })
  return out
}

const count = (output: string | undefined) => {
  try {
    const value = JSON.parse(output ?? "")
    return Array.isArray(value) ? value.length : undefined
  } catch {
    return undefined
  }
}

/** A read, said the way a person would say it. */
function readLine(part: ToolPart) {
  const input = (part.input ?? {}) as {
    query?: string
    kind?: string
    status?: string
  }
  const found = count(part.output)
  const n = found === undefined ? "" : ` · ${found} found`
  if (part.name === "search_facts")
    return `Searched for “${input.query ?? ""}”${n}`
  if (part.name === "list_facts")
    return `Listed ${[input.status, input.kind].filter(Boolean).join(" ") || "all"} facts${n}`
  return "Read a fact's history"
}

/**
 * What the assistant did between its paragraphs. Reads fold into one line you can open; every edit stays
 * visible as a change card, because those are the moments you may want to undo.
 */
function Activity({
  parts,
  onChanged,
}: {
  parts: ToolPart[]
  onChanged: () => void
}) {
  const reads = parts.filter((p) => readTools.has(p.name) && p.state === "done")
  const running = parts.find((p) => p.state === "running")
  const errors = parts.filter((p) => p.state === "error")
  const writes = parts.filter(
    (p) => !readTools.has(p.name) && p.state === "done"
  )

  return (
    <div className="flex flex-col gap-2">
      {reads.length > 0 && (
        <Collapsible className="group/reads">
          <CollapsibleTrigger className="flex items-center gap-1.5 rounded-md text-xs text-muted-foreground transition-colors hover:text-foreground">
            <SearchIcon className="size-3.5" />
            Read your facts{" "}
            {reads.length === 1 ? "once" : `${reads.length} times`}
            <ChevronDownIcon className="size-3.5 transition-transform duration-150 group-data-open/reads:rotate-180" />
          </CollapsibleTrigger>
          <CollapsibleContent>
            <ul className="mt-1.5 flex flex-col gap-1 border-l pl-3 text-xs text-muted-foreground">
              {reads.map((p) => (
                <li key={p.id}>{readLine(p)}</li>
              ))}
            </ul>
          </CollapsibleContent>
        </Collapsible>
      )}
      {writes.map((p) =>
        p.changes?.length ? (
          p.changes.map((event) => (
            <ChangeCard key={event.id} event={event} onChanged={onChanged} />
          ))
        ) : (
          <p key={p.id} className="text-xs text-muted-foreground">
            {toolLabels[p.name] ?? p.name}
          </p>
        )
      )}
      {errors.map((p) => (
        <p
          key={p.id}
          className="flex items-start gap-2 text-xs text-destructive"
        >
          <CircleAlertIcon className="mt-px size-3.5 shrink-0" /> {p.output}
        </p>
      ))}
      {running && (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Spinner />{" "}
          {readTools.has(running.name)
            ? "Reading your facts"
            : "Updating your facts"}
        </p>
      )}
    </div>
  )
}

function HowItWorks() {
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button variant="ghost" size="icon-sm" aria-label="How it works" />
        }
      >
        <CircleHelpIcon />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(22rem,calc(100vw-2rem))]">
        <PopoverHeader>
          <PopoverTitle>How this chat works</PopoverTitle>
          <PopoverDescription>
            The model reads and edits your knowledge base with a few tools.
            Nothing changes behind your back.
          </PopoverDescription>
        </PopoverHeader>
        <ol className="mt-3 flex flex-col gap-2.5 text-sm">
          {steps.map(([title, body], i) => (
            <li key={title} className="flex gap-2.5">
              <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted font-mono text-xs tabular-nums">
                {i + 1}
              </span>
              <span>
                <span className="font-medium">{title}.</span>{" "}
                <span className="text-muted-foreground">{body}</span>
              </span>
            </li>
          ))}
        </ol>
      </PopoverContent>
    </Popover>
  )
}

const Avatar = () => (
  <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg border bg-background">
    <BrandMark className="size-4" />
  </span>
)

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

  const last = messages.at(-1)
  const thinking =
    pending && last?.role === "assistant" && last.parts.length === 0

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
        <div className="flex min-w-0 flex-1 flex-col">
          <h2 className="truncate text-sm font-semibold">
            {searching
              ? "Search test"
              : (conversation?.title ?? "New conversation")}
          </h2>
          <p className="truncate text-xs text-muted-foreground">
            {!ready
              ? "Add a resume to get started"
              : searching
                ? "What Provenfit retrieves for a question"
                : `Provenfit · knows ${facts.length} facts about you`}
          </p>
        </div>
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
          <HowItWorks />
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
          <Conversation className="min-h-0">
            <ConversationContent className="gap-7 px-4 py-6">
              {messages.length === 0 ? (
                <ConversationEmptyState className="items-stretch justify-start gap-5 p-0 text-left">
                  <div className="flex flex-col gap-1.5">
                    <h3 className="text-base font-semibold text-balance">
                      {ready
                        ? `Everything Provenfit knows about ${name || "you"}, one message away`
                        : "Nothing to talk about yet"}
                    </h3>
                    <p className="text-sm text-pretty text-muted-foreground">
                      {ready
                        ? "Ask a question, tell it something new, or correct a detail. Only the facts involved change, and each change can be undone."
                        : "Add your resume under Sources first. Then this is the easiest way to keep it current."}
                    </p>
                  </div>
                  {ready && (
                    <ul className="flex flex-col gap-2">
                      {examples.map((e) => (
                        <li key={e.label}>
                          <Suggestion
                            suggestion={e.text}
                            onClick={(s) => {
                              onInput(s)
                              textarea.current?.focus()
                            }}
                            className="h-auto w-full justify-start gap-3 rounded-xl px-3.5 py-2.5 text-left whitespace-normal"
                          >
                            <span className="w-8 shrink-0 font-mono text-xs text-muted-foreground">
                              {e.label}
                            </span>
                            <span className="text-sm">{e.text}</span>
                          </Suggestion>
                        </li>
                      ))}
                    </ul>
                  )}
                </ConversationEmptyState>
              ) : (
                messages.map((message) =>
                  message.role === "user" ? (
                    <Message
                      key={message.id}
                      from="user"
                      className="max-w-[85%]"
                    >
                      <MessageContent className="group-[.is-user]:rounded-2xl group-[.is-user]:rounded-br-md group-[.is-user]:bg-foreground group-[.is-user]:px-4 group-[.is-user]:py-2.5 group-[.is-user]:text-background">
                        {message.parts.map((part, i) =>
                          part.type === "text" ? (
                            <p
                              key={i}
                              className="text-[0.9375rem] leading-relaxed whitespace-pre-wrap"
                            >
                              {part.text}
                            </p>
                          ) : null
                        )}
                      </MessageContent>
                    </Message>
                  ) : (
                    <Message
                      key={message.id}
                      from="assistant"
                      className="max-w-full flex-row gap-3"
                    >
                      <Avatar />
                      <MessageContent className="w-full min-w-0 gap-3 text-[0.9375rem] leading-relaxed">
                        {segments(message.parts).map((segment) =>
                          segment.kind === "text" ? (
                            <MessageResponse key={segment.key}>
                              {segment.text}
                            </MessageResponse>
                          ) : (
                            <Activity
                              key={segment.key}
                              parts={segment.parts}
                              onChanged={onChanged}
                            />
                          )
                        )}
                        {thinking && message === last && (
                          <span className="flex items-center gap-2 text-sm text-muted-foreground">
                            <Spinner /> Thinking
                          </span>
                        )}
                      </MessageContent>
                    </Message>
                  )
                )
              )}
            </ConversationContent>
            <ConversationScrollButton />
          </Conversation>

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
                className="justify-between px-3 pb-2.5"
              >
                <span className="hidden text-xs text-muted-foreground sm:inline">
                  <kbd className="font-sans">Enter</kbd> to send ·{" "}
                  <kbd className="font-sans">Shift Enter</kbd> for a new line
                </span>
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
