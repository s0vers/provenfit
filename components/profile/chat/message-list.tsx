"use client"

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
import { Activity } from "@/components/profile/chat/activity"
import { segments } from "@/components/profile/chat/chat-events"
import { Spinner } from "@/components/ui/spinner"
import type { ChatMessage } from "@/lib/chat-types"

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

const Avatar = () => (
  <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg border bg-background">
    <BrandMark className="size-4" />
  </span>
)

/** The conversation so far, or examples to start one. Replies show their text and what they did to your facts. */
export function MessageList({
  messages,
  ready,
  name,
  pending,
  onChanged,
  onExample,
}: {
  messages: ChatMessage[]
  ready: boolean
  name: string
  pending: boolean
  onChanged: () => void
  onExample: (text: string) => void
}) {
  const last = messages.at(-1)
  const thinking =
    pending && last?.role === "assistant" && last.parts.length === 0

  return (
    <Conversation className="min-h-0">
      <ConversationContent className="gap-7 px-4 py-6">
        {messages.length === 0 ? (
          <ConversationEmptyState className="items-stretch justify-start gap-5 p-0 text-left">
            <h3 className="text-base font-semibold text-balance">
              {ready
                ? `Ask Provenfit about ${name || "your profile"}`
                : "Add your resume first"}
            </h3>
            {ready && (
              <ul className="flex flex-col gap-2">
                {examples.map((e) => (
                  <li key={e.label}>
                    <Suggestion
                      suggestion={e.text}
                      onClick={onExample}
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
              <Message key={message.id} from="user" className="max-w-[85%]">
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
  )
}
