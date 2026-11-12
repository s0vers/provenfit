"use client"

import { Badge } from "@/components/ui/badge"
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "@/components/ui/hover-card"
import type { Chunk } from "@/lib/domain"

/** A citation to a knowledge-base chunk, labelled by its title; hover shows exactly what the model was given. */
export function ChunkChip({
  id,
  chunks,
}: {
  id: string
  chunks: Map<string, Chunk>
}) {
  const chunk = chunks.get(id)
  return (
    <HoverCard>
      <HoverCardTrigger
        render={
          <Badge
            variant="outline"
            render={<button type="button" />}
            className="max-w-full cursor-help gap-1.5 before:size-1.5 before:rounded-full before:bg-signal-ink before:content-['']"
          />
        }
      >
        <span className="truncate">{chunk?.title || "Removed fact"}</span>
      </HoverCardTrigger>
      <HoverCardContent className="w-80">
        {chunk ? (
          <div className="flex flex-col gap-2 text-sm">
            <div className="font-medium">{chunk.title}</div>
            <p className="text-xs text-muted-foreground">{chunk.header}</p>
            <p className="line-clamp-[10] whitespace-pre-line">{chunk.text}</p>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            This chunk is no longer in the knowledge base.
          </p>
        )}
      </HoverCardContent>
    </HoverCard>
  )
}
