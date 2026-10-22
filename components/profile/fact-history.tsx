"use client"

import { useEffect, useState } from "react"
import { ChevronDownIcon } from "lucide-react"

import { ChangeCard } from "@/components/profile/fact-actions"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import type { FactEvent } from "@/lib/domain"
import { formatDate } from "@/lib/format"

/** Every write to the knowledge base, newest first, one collapsible group per day with the latest open. */
export function FactHistory({
  version,
  onChanged,
}: {
  version: string
  onChanged: () => void
}) {
  const [events, setEvents] = useState<FactEvent[] | null | "failed">(null)

  useEffect(() => {
    let live = true
    fetch("/api/knowledge/history")
      .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
      .then((data: FactEvent[]) => live && setEvents(data))
      .catch(() => live && setEvents("failed"))
    return () => {
      live = false
    }
  }, [version])

  if (events === "failed") {
    return (
      <p className="text-sm text-destructive">
        Could not load the history. Reload the page to try again.
      </p>
    )
  }
  if (!events) {
    return (
      <div className="flex flex-col gap-2">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-12 w-full" />
        ))}
      </div>
    )
  }
  if (!events.length) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyTitle>No changes yet</EmptyTitle>
          <EmptyDescription>
            Every fact added, corrected, or retired shows up here with where it
            came from.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }

  const days = new Map<string, FactEvent[]>()
  for (const event of events) {
    const day = formatDate(event.createdAt)
    days.set(day, [...(days.get(day) ?? []), event])
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        Each fact&apos;s latest change can be undone. Undoing is recorded here
        too.
      </p>
      {[...days.entries()].map(([day, dayEvents], d) => (
        <Collapsible key={day} defaultOpen={d === 0} className="group/day">
          <CollapsibleTrigger className="flex w-full items-center gap-2 py-1.5 text-left text-sm">
            <ChevronDownIcon className="size-4 -rotate-90 text-muted-foreground transition-transform duration-150 group-data-open/day:rotate-0" />
            <span className="font-medium">{day}</span>
            <span className="text-muted-foreground tabular-nums">
              {dayEvents.length} {dayEvents.length === 1 ? "change" : "changes"}
            </span>
          </CollapsibleTrigger>
          <CollapsibleContent className="flex flex-col gap-2 pt-1.5 pl-6">
            {dayEvents.map((event) => (
              <ChangeCard
                key={event.id}
                event={event}
                onChanged={onChanged}
                undoable={
                  events.findIndex((e) => e.chunkId === event.chunkId) ===
                  events.indexOf(event)
                }
              />
            ))}
          </CollapsibleContent>
        </Collapsible>
      ))}
    </div>
  )
}
