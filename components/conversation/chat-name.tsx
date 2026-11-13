"use client"

import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"

import { renameChat } from "@/app/actions"
import { Input } from "@/components/ui/input"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

/**
 * A chat's name in its header, which is also where it is renamed: a click turns the name into a field. Enter or
 * leaving the field saves it, and Escape puts the name back.
 */
export function ChatName({ chat, label }: { chat: string; label: string }) {
  const router = useRouter()
  const [editing, setEditing] = useState(false)
  const [refused, setRefused] = useState<string>()
  const [saving, save] = useTransition()

  const done = (name: string) => {
    setEditing(false)
    if (!name.trim() || name.trim() === label) return
    save(async () => {
      setRefused((await renameChat(chat, name)).error)
      router.refresh()
    })
  }

  if (editing)
    return (
      <Input
        aria-label="Chat name"
        defaultValue={label}
        maxLength={80}
        autoFocus
        onFocus={(event) => event.currentTarget.select()}
        onBlur={(event) => done(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur()
          if (event.key === "Escape") setEditing(false)
        }}
        className="h-9 w-[min(32rem,100%)] text-lg font-semibold tracking-tight"
      />
    )
  return (
    <span className="flex min-w-0 items-baseline gap-3">
      <Tooltip>
        <TooltipTrigger
          render={
            <button
              type="button"
              disabled={saving}
              onClick={() => setEditing(true)}
              className="min-w-0 truncate rounded-lg text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          }
        >
          {label}
        </TooltipTrigger>
        <TooltipContent>Rename chat</TooltipContent>
      </Tooltip>
      {refused && (
        <span role="alert" className="text-sm font-normal text-destructive">
          {refused}
        </span>
      )}
    </span>
  )
}
