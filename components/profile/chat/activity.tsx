"use client"

import { ChevronDownIcon, CircleAlertIcon, SearchIcon } from "lucide-react"

import type { ToolPart } from "@/components/profile/chat/chat-events"
import { ChangeCard } from "@/components/profile/fact-actions"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import { Spinner } from "@/components/ui/spinner"
import { toolLabels } from "@/lib/chat-types"

const readTools = new Set(["search_facts", "list_facts", "fact_history"])

const count = (output: string | undefined) => {
  try {
    const value = JSON.parse(output ?? "")
    return Array.isArray(value) ? value.length : undefined
  } catch {
    return undefined
  }
}

/** A read, said the way a person would say it. */
function readLine(part: ToolPart) {
  const input = (part.input ?? {}) as {
    query?: string
    kind?: string
    status?: string
  }
  const found = count(part.output)
  const n = found === undefined ? "" : ` · ${found} found`
  if (part.name === "search_facts")
    return `Searched for “${input.query ?? ""}”${n}`
  if (part.name === "list_facts")
    return `Listed ${[input.status, input.kind].filter(Boolean).join(" ") || "all"} facts${n}`
  return "Read a fact's history"
}

/**
 * What the assistant did between its paragraphs. Reads fold into one line you can open; every edit stays
 * visible as a change card, because those are the moments you may want to undo.
 */
export function Activity({
  parts,
  onChanged,
}: {
  parts: ToolPart[]
  onChanged: () => void
}) {
  const reads = parts.filter((p) => readTools.has(p.name) && p.state === "done")
  const running = parts.find((p) => p.state === "running")
  const errors = parts.filter((p) => p.state === "error")
  const writes = parts.filter(
    (p) => !readTools.has(p.name) && p.state === "done"
  )

  return (
    <div className="flex flex-col gap-2">
      {reads.length > 0 && (
        <Collapsible className="group/reads">
          <CollapsibleTrigger className="flex items-center gap-1.5 rounded-md text-xs text-muted-foreground transition-colors hover:text-foreground">
            <SearchIcon className="size-3.5" />
            Read your facts{" "}
            {reads.length === 1 ? "once" : `${reads.length} times`}
            <ChevronDownIcon className="size-3.5 transition-transform duration-150 group-data-open/reads:rotate-180" />
          </CollapsibleTrigger>
          <CollapsibleContent>
            <ul className="mt-1.5 flex flex-col gap-1 border-l pl-3 text-xs text-muted-foreground">
              {reads.map((p) => (
                <li key={p.id}>{readLine(p)}</li>
              ))}
            </ul>
          </CollapsibleContent>
        </Collapsible>
      )}
      {writes.map((p) =>
        p.changes?.length ? (
          p.changes.map((event) => (
            <ChangeCard key={event.id} event={event} onChanged={onChanged} />
          ))
        ) : (
          <p key={p.id} className="text-xs text-muted-foreground">
            {toolLabels[p.name] ?? p.name}
          </p>
        )
      )}
      {errors.map((p) => (
        <p
          key={p.id}
          className="flex items-start gap-2 text-xs text-destructive"
        >
          <CircleAlertIcon className="mt-px size-3.5 shrink-0" /> {p.output}
        </p>
      ))}
      {running && (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <Spinner />{" "}
          {readTools.has(running.name)
            ? "Reading your facts"
            : "Updating your facts"}
        </p>
      )}
    </div>
  )
}
