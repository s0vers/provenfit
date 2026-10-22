"use client"

import { useDeferredValue, useState } from "react"
import { ChevronDownIcon, SearchIcon } from "lucide-react"

import { FactMenu } from "@/components/profile/fact-actions"

import { Badge } from "@/components/ui/badge"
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
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group"
import {
  Item,
  ItemActions,
  ItemContent,
  ItemGroup,
  ItemTitle,
} from "@/components/ui/item"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import type { Chunk, ChunkKind } from "@/lib/domain"
import { formatDate, sourceLabel, statusLabels } from "@/lib/format"
import { cn } from "@/lib/utils"

const groups: { kind: ChunkKind; label: string }[] = [
  { kind: "summary", label: "Summary" },
  { kind: "experience", label: "Work experience" },
  { kind: "project", label: "Projects" },
  { kind: "skills", label: "Skills" },
  { kind: "education", label: "Education" },
  { kind: "certifications", label: "Certifications" },
  { kind: "preferences", label: "Preferences" },
  { kind: "about", label: "In your words" },
  { kind: "guidance", label: "Search rules" },
  { kind: "history", label: "Application history" },
  { kind: "note", label: "Notes" },
]

const needsReview = (c: Chunk) => c.status !== "confirmed"

type FactActions = { onChanged: () => void; onDiscuss: (fact: Chunk) => void }

export function FactsList({
  facts,
  onChanged,
  onDiscuss,
}: { facts: Chunk[] } & FactActions) {
  const [filter, setFilter] = useState<"all" | "review">("all")
  const [search, setSearch] = useState("")
  const term = useDeferredValue(search.trim().toLowerCase())
  const reviewCount = facts.filter(needsReview).length
  const shown = facts.filter(
    (c) =>
      (filter === "all" || needsReview(c)) &&
      (!term || `${c.title}\n${c.text}\n${c.note}`.toLowerCase().includes(term))
  )

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <InputGroup className="sm:max-w-72">
          <InputGroupAddon>
            <SearchIcon />
          </InputGroupAddon>
          <InputGroupInput
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter facts"
            aria-label="Filter facts"
            spellCheck={false}
            autoComplete="off"
          />
        </InputGroup>
        <ToggleGroup
          variant="outline"
          size="sm"
          value={[filter]}
          onValueChange={(value) =>
            value[0] && setFilter(value[0] as "all" | "review")
          }
        >
          <ToggleGroupItem value="all">All {facts.length}</ToggleGroupItem>
          <ToggleGroupItem value="review" disabled={!reviewCount}>
            Needs review {reviewCount}
          </ToggleGroupItem>
        </ToggleGroup>
      </div>

      {shown.length === 0 && (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>No facts match</EmptyTitle>
            <EmptyDescription>
              Clear the filter, or ask the chat what it knows.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}

      {groups.map(({ kind, label }) => {
        const inGroup = shown.filter((c) => c.kind === kind)
        if (!inGroup.length) return null
        // A filter, or a fact waiting on a decision, opens the group; the key remounts it when that changes.
        const open =
          Boolean(term) || filter === "review" || inGroup.some(needsReview)
        return (
          <Collapsible
            key={`${kind}-${open}`}
            defaultOpen={open}
            className="group/kind"
          >
            <CollapsibleTrigger className="flex w-full items-center gap-2 py-1 text-left text-sm">
              <ChevronDownIcon className="size-4 -rotate-90 text-muted-foreground transition-transform duration-150 group-data-open/kind:rotate-0" />
              <span className="font-medium">{label}</span>
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {inGroup.length}
              </span>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <ItemGroup className="gap-2 pt-2 pl-6">
                {inGroup.map((fact) => (
                  <FactItem
                    key={fact.id}
                    fact={fact}
                    onChanged={onChanged}
                    onDiscuss={onDiscuss}
                  />
                ))}
              </ItemGroup>
            </CollapsibleContent>
          </Collapsible>
        )
      })}
    </div>
  )
}

function FactItem({
  fact,
  onChanged,
  onDiscuss,
}: { fact: Chunk } & FactActions) {
  const status =
    fact.status === "confirmed" || fact.status === "retired"
      ? null
      : fact.status

  return (
    <Item
      variant="outline"
      size="sm"
      className={cn(
        "items-start",
        status === "conflict" && "border-destructive/40"
      )}
    >
      <ItemContent className="min-w-0 gap-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <ItemTitle className="text-pretty">{fact.title}</ItemTitle>
          {status && (
            <Badge variant={status === "conflict" ? "destructive" : "outline"}>
              {statusLabels[status]}
            </Badge>
          )}
        </div>
        {fact.note && (
          <p className="text-xs text-pretty text-muted-foreground">
            {fact.note}
          </p>
        )}
        <FactText text={fact.text} />
        <p className="text-xs text-muted-foreground">
          From {sourceLabel(fact.source)}
          {fact.updatedAt && <> · {formatDate(fact.updatedAt)}</>}
        </p>
      </ItemContent>
      <ItemActions>
        <FactMenu fact={fact} onChanged={onChanged} onDiscuss={onDiscuss} />
      </ItemActions>
    </Item>
  )
}

const BULLET = /^\s*[-*•]\s+/
const SHOWN_BULLETS = 3

/** Lines written as "- item" are a list, and long lists open on request instead of being cut mid-sentence. */
export function FactText({ text }: { text: string }) {
  const [open, setOpen] = useState(false)
  const lines = text.split("\n").filter((l) => l.trim())
  const bullets = lines.filter((l) => BULLET.test(l))
  if (bullets.length < 2)
    return (
      <p className="line-clamp-6 text-sm text-pretty whitespace-pre-line">
        {text}
      </p>
    )

  const lead = lines.filter((l) => !BULLET.test(l))
  const shown = open ? bullets : bullets.slice(0, SHOWN_BULLETS)
  return (
    <div className="flex flex-col gap-1.5 text-sm">
      {lead.length > 0 && <p className="text-pretty">{lead.join(" ")}</p>}
      <ul className="flex list-disc flex-col gap-1 pl-4 marker:text-muted-foreground">
        {shown.map((line, i) => (
          <li key={i} className="text-pretty">
            {line.replace(BULLET, "")}
          </li>
        ))}
      </ul>
      {bullets.length > SHOWN_BULLETS && (
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="self-start text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
        >
          {open ? "Show less" : `Show ${bullets.length - SHOWN_BULLETS} more`}
        </button>
      )}
    </div>
  )
}
