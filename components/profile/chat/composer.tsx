"use client"

import { ArrowUpIcon, SquareIcon } from "lucide-react"

import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupTextarea,
} from "@/components/ui/input-group"
import { cn } from "@/lib/utils"

/** The message box: Enter sends, Shift+Enter breaks the line, and Stop ends a reply in progress. */
export function Composer({
  ref,
  input,
  onInput,
  onSend,
  onStop,
  ready,
  pending,
}: {
  ref: React.Ref<HTMLTextAreaElement>
  input: string
  onInput: (value: string) => void
  onSend: () => void
  onStop: () => void
  ready: boolean
  pending: boolean
}) {
  return (
    <form
      className="p-3 pt-0"
      onSubmit={(e) => {
        e.preventDefault()
        onSend()
      }}
    >
      <InputGroup
        className={cn(
          "rounded-2xl bg-background shadow-[0_1px_2px_oklch(0_0_0/0.05),0_4px_12px_-6px_oklch(0_0_0/0.08)] dark:bg-input/30",
          "has-[[data-slot=input-group-control]:focus-visible]:border-signal-ink/60 has-[[data-slot=input-group-control]:focus-visible]:ring-signal/30"
        )}
      >
        <InputGroupTextarea
          ref={ref}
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
        <InputGroupAddon align="block-end" className="justify-end px-3 pb-2.5">
          {pending ? (
            <InputGroupButton
              type="button"
              variant="outline"
              size="icon-sm"
              className="ml-auto size-8 rounded-xl"
              onClick={onStop}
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
  )
}
