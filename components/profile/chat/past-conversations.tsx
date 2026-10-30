"use client"

import { useState } from "react"
import { CheckIcon, HistoryIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Spinner } from "@/components/ui/spinner"
import type { ChatConversation } from "@/lib/chat-types"
import { formatDate } from "@/lib/format"

/** A menu of earlier conversations, loaded each time it opens, to pick one to continue. */
export function PastConversations({
  current,
  disabled,
  onOpen,
}: {
  current: ChatConversation | null
  disabled: boolean
  onOpen: (conversation: ChatConversation) => void
}) {
  const [past, setPast] = useState<ChatConversation[] | null | "failed">(null)

  return (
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
            disabled={disabled}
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
                onClick={() => onOpen(c)}
                className="items-start gap-2"
              >
                {c.id === current?.id ? (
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
  )
}
