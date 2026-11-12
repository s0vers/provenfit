"use client"

import { ChevronDownIcon } from "lucide-react"

import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible"
import type { Application } from "@/lib/domain"

type Version = NonNullable<Application["resumeVersions"]>[number]

function ResumeEdit({ version }: { version: Version }) {
  return (
    <li className="flex flex-col gap-1.5">
      <p className="self-end rounded-lg bg-muted px-3 py-1.5 text-pretty">
        {version.instruction}
      </p>
      {version.note && (
        <p className="border-l-2 border-signal-ink/60 pl-3 text-pretty text-muted-foreground">
          {version.note}
        </p>
      )}
    </li>
  )
}

/** The edits made to the resume so far: the latest one in view, the earlier ones folded away. */
export function ResumeHistory({ versions }: { versions: Version[] }) {
  const last = versions.at(-1)
  const earlier = versions.slice(0, -1)

  return (
    <>
      {earlier.length > 0 && (
        <Collapsible className="group/history">
          <CollapsibleTrigger className="flex w-full items-center gap-2 text-left text-sm text-muted-foreground">
            <ChevronDownIcon className="size-4 -rotate-90 transition-transform duration-150 group-data-open/history:rotate-0" />
            {earlier.length} earlier {earlier.length === 1 ? "edit" : "edits"}
          </CollapsibleTrigger>
          <CollapsibleContent>
            <ol className="flex flex-col gap-3 pt-3 text-sm">
              {earlier.map((v) => (
                <ResumeEdit key={v.editedAt} version={v} />
              ))}
            </ol>
          </CollapsibleContent>
        </Collapsible>
      )}
      {last && (
        <ol className="text-sm">
          <ResumeEdit version={last} />
        </ol>
      )}
    </>
  )
}
