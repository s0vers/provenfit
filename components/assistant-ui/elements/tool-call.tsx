"use client"

import { CheckIcon, ChevronRightIcon, XIcon } from "lucide-react"
import { cn } from "@/lib/utils"
import {
  CollapsibleRoot as Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/assistant-ui/collapsible-root"
import { collapsePanel, field, mono, ShimmerLabel, SwapLabel } from "./surfaces"

export interface ToolCallProps {
  label: string
  activeLabel: string
  query: string
  request: string
  result: string
  running: boolean
  failed?: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
  className?: string
}

export function ToolCall({
  label,
  activeLabel,
  query,
  request,
  result,
  running,
  failed = false,
  open,
  onOpenChange,
  className,
}: ToolCallProps) {
  return (
    <Collapsible
      data-slot="tool-call"
      open={open}
      onOpenChange={onOpenChange}
      className={cn("w-full", className)}
    >
      <CollapsibleTrigger className="group/trigger flex w-full items-center gap-2 rounded-md py-1 text-[13.5px] text-muted-foreground transition-colors outline-none hover:text-foreground/90">
        <ChevronRightIcon className="size-3.5 shrink-0 opacity-60 transition-transform duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] group-data-panel-open/trigger:rotate-90 group-data-open/trigger:rotate-90 motion-reduce:transition-none" />
        <SwapLabel active={running ? 0 : 1} className="shrink-0 text-start whitespace-nowrap">
          <ShimmerLabel active={running} className="relative inline-block leading-none">
            {activeLabel}
          </ShimmerLabel>
          <>{label}</>
        </SwapLabel>
        {/* Provenfit: a call with nothing to name has no chip, where an empty one would be a grey smudge. */}
        {query && (
          <span
            className={cn(
              mono,
              "min-w-0 truncate rounded-md bg-foreground/[0.06] px-1.5 py-0.5 text-foreground/70",
            )}
          >
            {query}
          </span>
        )}
        <span className="ms-auto flex w-4 shrink-0 items-center justify-end">
          {running ? null : failed ? (
            <XIcon
              role="img"
              aria-label="Failed"
              className="size-3.5 animate-in text-destructive duration-200 zoom-in-90 fade-in"
            />
          ) : (
            <CheckIcon className="size-3.5 animate-in text-proof duration-200 zoom-in-90 fade-in" />
          )}
        </span>
      </CollapsibleTrigger>
      <CollapsibleContent className={cn(collapsePanel, "outline-none")}>
        <div className={cn(field, "mt-2 overflow-hidden rounded-2xl text-xs")}>
          <div className="px-3.5 pt-2.5 pb-2">
            <p className={cn(mono, "mb-1 text-muted-foreground")}>Request</p>
            <p className="font-mono break-words text-muted-foreground">{request}</p>
          </div>
          <div className="mx-3.5 h-px bg-foreground/[0.06]" />
          <div className="px-3.5 pt-2 pb-2.5">
            <p className={cn(mono, "mb-1 text-muted-foreground")}>Result</p>
            <p className="break-words text-foreground/90">{result}</p>
          </div>
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}
