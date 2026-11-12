"use client"

import {
  ActionBarPrimitive,
  AttachmentPrimitive,
  AuiIf,
  ComposerPrimitive,
  MessagePrimitive,
  SuggestionPrimitive,
  ThreadPrimitive,
  type ToolCallMessagePartComponent,
} from "@assistant-ui/react"
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CheckIcon,
  CopyIcon,
  FileTextIcon,
  PaperclipIcon,
  RefreshCwIcon,
  SquareIcon,
  XIcon,
} from "lucide-react"

import { MarkdownText } from "@/components/assistant-ui/markdown-text"
import { TooltipIconButton } from "@/components/assistant-ui/tooltip-icon-button"
import { CheckIcon as ProofMark } from "@/components/icons"
import { Button } from "@/components/ui/button"

// The conversation, built from assistant-ui's primitives: the scrolling thread that follows a reply, the
// composer with attachments, message actions and suggestions. Only the parts Provenfit uses are here.

/** The round check beside everything the agent says. It is the agent's mark, not the logo. */
function AgentMark() {
  return (
    <span
      aria-hidden="true"
      className="mt-px grid size-7 flex-none place-items-center rounded-full bg-primary text-primary-foreground"
    >
      <ProofMark className="size-4" />
    </span>
  )
}

function UserMessage() {
  return (
    <MessagePrimitive.Root className="flex animate-in flex-col items-end gap-2 duration-150 fade-in slide-in-from-bottom-1">
      <div className="max-w-140 rounded-[20px] rounded-br-md bg-bubble px-4.5 py-2.5 text-[15px] leading-relaxed wrap-break-word whitespace-pre-wrap text-bubble-foreground">
        <MessagePrimitive.Parts />
      </div>
    </MessagePrimitive.Root>
  )
}

/** The agent speaks in plain text beside its mark. A skill's result sits in the reply as its card. */
function AssistantMessage({ skill }: { skill: ToolCallMessagePartComponent }) {
  return (
    <MessagePrimitive.Root className="group/message flex animate-in gap-3.5 duration-150 fade-in slide-in-from-bottom-1">
      <AgentMark />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-col gap-3 text-[15px] leading-relaxed wrap-break-word">
          <MessagePrimitive.Parts components={{ Text: MarkdownText, tools: { Fallback: skill } }} />
        </div>
        <ActionBarPrimitive.Root
          hideWhenRunning
          autohide="not-last"
          className="-ml-2 flex gap-0.5 text-muted-foreground"
        >
          <ActionBarPrimitive.Copy render={<TooltipIconButton tooltip="Copy" />}>
            <AuiIf condition={(state) => state.message.isCopied}>
              <CheckIcon />
            </AuiIf>
            <AuiIf condition={(state) => !state.message.isCopied}>
              <CopyIcon />
            </AuiIf>
          </ActionBarPrimitive.Copy>
          <ActionBarPrimitive.Reload render={<TooltipIconButton tooltip="Try again" />}>
            <RefreshCwIcon />
          </ActionBarPrimitive.Reload>
        </ActionBarPrimitive.Root>
      </div>
    </MessagePrimitive.Root>
  )
}

/** A document waiting in the composer to be sent, with a way to take it back out. */
function PendingAttachment() {
  return (
    <AttachmentPrimitive.Root className="flex items-center gap-2 rounded-full bg-secondary py-1 pr-1 pl-3 text-[13px]">
      <FileTextIcon className="size-4 text-muted-foreground" aria-hidden="true" />
      <span className="max-w-60 truncate">
        <AttachmentPrimitive.Name />
      </span>
      <AttachmentPrimitive.Remove
        render={<TooltipIconButton tooltip="Remove" className="size-6 rounded-full" />}
      >
        <XIcon />
      </AttachmentPrimitive.Remove>
    </AttachmentPrimitive.Root>
  )
}

function Composer() {
  return (
    <ComposerPrimitive.Root className="flex w-full flex-col gap-2 rounded-[26px] bg-card p-2 shadow-card ring-1 ring-input transition-shadow duration-150 focus-within:ring-foreground/40">
      <div className="flex flex-wrap gap-2 px-1 empty:hidden">
        <ComposerPrimitive.Attachments>{() => <PendingAttachment />}</ComposerPrimitive.Attachments>
      </div>
      <div className="flex items-end gap-1">
        <ComposerPrimitive.AddAttachment
          render={
            <TooltipIconButton
              tooltip="Add a resume or document"
              variant="ghost"
              className="size-9 rounded-full text-muted-foreground"
            />
          }
        >
          <PaperclipIcon className="size-4.5" />
        </ComposerPrimitive.AddAttachment>
        <ComposerPrimitive.Input
          rows={1}
          autoFocus
          aria-label="Message"
          placeholder="Message Provenfit"
          className="max-h-48 min-h-9 flex-1 resize-none bg-transparent px-1 py-1.5 text-[15px] outline-none placeholder:text-muted-foreground"
        />
        <AuiIf condition={(state) => !state.thread.isRunning}>
          <ComposerPrimitive.Send render={<Button size="icon" aria-label="Send" />}>
            <ArrowUpIcon />
          </ComposerPrimitive.Send>
        </AuiIf>
        <AuiIf condition={(state) => state.thread.isRunning}>
          <ComposerPrimitive.Cancel
            render={<Button size="icon" variant="secondary" aria-label="Stop" />}
          >
            <SquareIcon className="fill-current" />
          </ComposerPrimitive.Cancel>
        </AuiIf>
      </div>
    </ComposerPrimitive.Root>
  )
}

/** Ways in for someone looking at an empty conversation. Each is sent as if typed. */
function Suggestions() {
  return (
    <div className="flex flex-wrap justify-center gap-2">
      <ThreadPrimitive.Suggestions>
        {() => (
          <SuggestionPrimitive.Trigger send render={<Button variant="secondary" size="sm" />}>
            <SuggestionPrimitive.Title />
          </SuggestionPrimitive.Trigger>
        )}
      </ThreadPrimitive.Suggestions>
    </div>
  )
}

export function Thread({ skill }: { skill: ToolCallMessagePartComponent }) {
  return (
    <ThreadPrimitive.Root className="flex min-h-0 flex-1 flex-col">
      <ThreadPrimitive.Viewport className="flex flex-1 flex-col overflow-y-auto scroll-smooth px-6">
        <div className="mx-auto flex w-full max-w-190 flex-1 flex-col pt-7">
          <AuiIf condition={(state) => state.thread.messages.length === 0}>
            <div className="flex flex-1 flex-col items-center justify-center gap-5 pb-10 text-center">
              <h2 className="text-xl font-semibold tracking-tight">What are you looking for?</h2>
              <Suggestions />
            </div>
          </AuiIf>
          <div className="flex flex-col gap-5.5 pb-10 empty:hidden">
            <ThreadPrimitive.Messages>
              {({ message }) =>
                message.role === "user" ? <UserMessage /> : <AssistantMessage skill={skill} />
              }
            </ThreadPrimitive.Messages>
          </div>
          <ThreadPrimitive.ViewportFooter className="sticky bottom-0 mt-auto flex flex-col bg-card pb-5.5">
            <ThreadPrimitive.ScrollToBottom
              render={
                <TooltipIconButton
                  tooltip="Jump to latest"
                  variant="secondary"
                  className="absolute -top-12 size-9 self-center rounded-full shadow-card disabled:invisible"
                />
              }
            >
              <ArrowDownIcon />
            </ThreadPrimitive.ScrollToBottom>
            <Composer />
          </ThreadPrimitive.ViewportFooter>
        </div>
      </ThreadPrimitive.Viewport>
    </ThreadPrimitive.Root>
  )
}
