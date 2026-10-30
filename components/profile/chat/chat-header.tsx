"use client"

import { ScanSearchIcon, SquarePenIcon, Trash2Icon } from "lucide-react"

import { BrandMark } from "@/components/brand"
import { PastConversations } from "@/components/profile/chat/past-conversations"
import { Button } from "@/components/ui/button"
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip"
import type { ChatConversation } from "@/lib/chat-types"

/** The chat's title bar: which conversation is open, and the buttons to search, start, reopen or delete one. */
export function ChatHeader({
  conversation,
  searching,
  toggleSearch,
  ready,
  pending,
  empty,
  startNew,
  open,
  remove,
}: {
  conversation: ChatConversation | null
  searching: boolean
  toggleSearch: () => void
  ready: boolean
  pending: boolean
  /** Nothing said yet, so there is no conversation to leave for a new one. */
  empty: boolean
  startNew: () => void
  open: (conversation: ChatConversation) => void
  remove: () => void
}) {
  return (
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
                onClick={toggleSearch}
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
                disabled={searching || pending || empty}
                aria-label="New conversation"
              />
            }
          >
            <SquarePenIcon />
          </TooltipTrigger>
          <TooltipContent>New conversation</TooltipContent>
        </Tooltip>
        <PastConversations
          current={conversation}
          disabled={searching || pending}
          onOpen={open}
        />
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
  )
}
