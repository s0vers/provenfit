"use client"

import { useState } from "react"
import {
  ArchiveIcon,
  CheckIcon,
  EllipsisIcon,
  MessageSquareTextIcon,
  PencilIcon,
  PlusIcon,
  Undo2Icon,
} from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import type { Chunk, FactEvent } from "@/lib/domain"
import { formatDate, sourceLabel, statusLabels } from "@/lib/format"
import { cn } from "@/lib/utils"

async function send(url: string, init: RequestInit) {
  let description: string
  try {
    const response = await fetch(url, init)
    if (response.ok) return true
    const data = await response.json().catch(() => ({}))
    description = data.error ?? `HTTP ${response.status}`
  } catch (error) {
    description = (error as Error).message
  }
  toast.add({ title: "That did not work", description, type: "error" })
  return false
}

const setStatus = (id: string, status: "confirmed" | "retired") =>
  send(`/api/knowledge/facts/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status }),
  })

const undo = (eventId: number) =>
  send(`/api/knowledge/events/${eventId}/revert`, { method: "POST" })

const actions: Record<
  FactEvent["action"],
  { verb: string; icon: typeof PlusIcon; tone: string }
> = {
  added: {
    verb: "Added",
    icon: PlusIcon,
    tone: "bg-signal text-signal-foreground",
  },
  updated: {
    verb: "Updated",
    icon: PencilIcon,
    tone: "bg-secondary text-secondary-foreground",
  },
  retired: {
    verb: "Retired",
    icon: ArchiveIcon,
    tone: "bg-muted text-muted-foreground",
  },
}

/**
 * One change to one fact, as a receipt: what happened, why, the text before and after, and a way back.
 * Used by the chat for every edit it makes and by the History tab.
 */
export function ChangeCard({
  event,
  onChanged,
  undoable = true,
}: {
  event: FactEvent
  onChanged: () => void
  /** False when a newer change to the same fact exists, since only the latest change can be undone. */
  undoable?: boolean
}) {
  const [state, setState] = useState<"idle" | "pending" | "undone">("idle")
  const { verb, icon: Icon, tone } = actions[event.action]
  const textChanged =
    event.before && event.after && event.before.text !== event.after.text
  const statusChanged =
    event.before && event.after && event.before.status !== event.after.status

  async function revert() {
    setState("pending")
    if (await undo(event.id)) {
      setState("undone")
      onChanged()
    } else setState("idle")
  }

  return (
    // Sized by its container, not the window: the same card sits in a narrow chat rail and a wide history list.
    <Collapsible
      className={cn(
        "@container/change rounded-lg border bg-card text-sm",
        state === "undone" && "opacity-60"
      )}
    >
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1 p-2.5">
        <span
          className={cn(
            "mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md",
            tone
          )}
        >
          <Icon className="size-3.5" />
        </span>
        <div className="flex min-w-0 flex-1 basis-48 flex-col gap-0.5">
          <p className="min-w-0">
            <span className="text-muted-foreground">{verb} </span>
            <span className="font-medium text-pretty">{event.title}</span>
          </p>
          <p className="text-xs text-pretty text-muted-foreground">
            {[
              statusChanged &&
                `${statusLabels[event.before!.status]} to ${statusLabels[event.after!.status]}`,
              event.reason,
              `via ${sourceLabel(event.source)}`,
              formatDate(event.createdAt),
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {(textChanged || event.action !== "updated") && (
            <CollapsibleTrigger render={<Button variant="ghost" size="xs" />}>
              Details
            </CollapsibleTrigger>
          )}
          {state === "undone" ? (
            <Badge variant="outline">Undone</Badge>
          ) : !undoable ? null : (
            <Button
              variant="ghost"
              size="xs"
              onClick={revert}
              disabled={state === "pending"}
              aria-label={`Undo: ${verb} ${event.title}`}
            >
              {state === "pending" ? (
                <Spinner data-icon="inline-start" />
              ) : (
                <Undo2Icon data-icon="inline-start" />
              )}
              Undo
            </Button>
          )}
        </div>
      </div>
      <CollapsibleContent className="grid gap-2 border-t p-2.5 @lg/change:grid-cols-2">
        {event.before && (event.action === "retired" || textChanged) && (
          <div className="rounded-md bg-muted/50 p-2.5">
            <p className="mb-1 text-xs text-muted-foreground">Before</p>
            <p className="whitespace-pre-line text-muted-foreground line-through decoration-muted-foreground/40">
              {event.before.text}
            </p>
          </div>
        )}
        {event.after && event.action !== "retired" && (
          <div
            className={cn(
              "rounded-md bg-accent/50 p-2.5",
              !event.before && "@lg/change:col-span-2"
            )}
          >
            <p className="mb-1 text-xs text-muted-foreground">
              {event.before ? "After" : "Text"}
            </p>
            <p className="whitespace-pre-line">{event.after.text}</p>
          </div>
        )}
      </CollapsibleContent>
    </Collapsible>
  )
}

/**
 * The facts Provenfit will not claim until you decide: conflicts, guesses, and outdated details. Each one is
 * a click to confirm or retire, or a jump into the chat when it needs a correction.
 */
export function ReviewQueue({
  facts,
  onChanged,
  onDiscuss,
}: {
  facts: Chunk[]
  onChanged: () => void
  onDiscuss: (fact: Chunk) => void
}) {
  const [pending, setPending] = useState<string | null>(null)

  async function decide(fact: Chunk, status: "confirmed" | "retired") {
    setPending(fact.id)
    if (await setStatus(fact.id, status)) {
      toast.add({
        title: status === "confirmed" ? "Confirmed" : "Retired",
        description: fact.title,
        type: "success",
      })
      onChanged()
    }
    setPending(null)
  }

  return (
    <ul className="flex flex-col gap-2">
      {facts.map((fact) => (
        <li
          key={fact.id}
          className="flex flex-col gap-2 rounded-lg border bg-card p-3 text-sm"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-pretty">{fact.title}</span>
            <Badge
              variant={fact.status === "conflict" ? "destructive" : "outline"}
            >
              {statusLabels[fact.status]}
            </Badge>
          </div>
          {fact.note && (
            <p className="text-xs text-pretty text-muted-foreground">
              {fact.note}
            </p>
          )}
          <p className="line-clamp-3 text-pretty whitespace-pre-line text-muted-foreground">
            {fact.text}
          </p>
          <div className="flex flex-wrap gap-1.5">
            <Button
              size="sm"
              variant="outline"
              onClick={() => decide(fact, "confirmed")}
              disabled={pending === fact.id}
            >
              <CheckIcon data-icon="inline-start" />
              It&apos;s right
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => onDiscuss(fact)}
              disabled={pending === fact.id}
            >
              <MessageSquareTextIcon data-icon="inline-start" />
              Correct it
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => decide(fact, "retired")}
              disabled={pending === fact.id}
            >
              <ArchiveIcon data-icon="inline-start" />
              Retire
            </Button>
          </div>
        </li>
      ))}
    </ul>
  )
}

/**
 * The actions any fact offers wherever it appears: confirm a flagged fact, take it to the chat, or retire
 * it. On devices with a pointer it fades in on hover or focus; on touch it is always there.
 */
export function FactMenu({
  fact,
  onChanged,
  onDiscuss,
  className,
}: {
  fact: Chunk
  onChanged: () => void
  onDiscuss: (fact: Chunk) => void
  className?: string
}) {
  const flagged = fact.status !== "confirmed" && fact.status !== "retired"

  async function decide(next: "confirmed" | "retired") {
    if (!(await setStatus(fact.id, next))) return
    toast.add({
      title: next === "confirmed" ? "Confirmed" : "Retired",
      description: fact.title,
      type: "success",
    })
    onChanged()
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            className={cn("shrink-0", className)}
            aria-label={`Actions for ${fact.title}`}
          />
        }
      >
        <EllipsisIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        {flagged && (
          <DropdownMenuItem onClick={() => decide("confirmed")}>
            <CheckIcon />
            It&apos;s right
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={() => onDiscuss(fact)}>
          <MessageSquareTextIcon />
          {flagged ? "Correct it with Provenfit" : "Ask or edit with Provenfit"}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          onClick={() => decide("retired")}
        >
          <ArchiveIcon />
          Retire
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
