import { Badge } from "@/components/ui/badge"
import type { z } from "zod"

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import type { importDocumentResult } from "@/lib/skills/results"

import { AddLinks } from "./add-link"
import { LeftOutList } from "./left-out"

// The first few facts show what was understood; the rest are one click away.
const shownAtFirst = 5

const collectionNames = { profile: "Profile", resume: "Resume", github: "GitHub", other: "Other" }

function Facts({ facts }: { facts: string[] }) {
  return (
    <ul className="flex flex-col">
      {facts.map((fact) => (
        <li key={fact} className="border-b border-border py-2.5 text-sm last:border-b-0">
          {fact}
        </li>
      ))}
    </ul>
  )
}

export function ImportDocumentCard({ result }: { result: z.infer<typeof importDocumentResult> }) {
  const { name, collection, facts, added, duplicate, leftOut } = result
  const outcome = duplicate
    ? "Already saved"
    : added === 1
      ? "1 fact saved"
      : `${added} facts saved`
  return (
    <section className="rounded-card px-4 pt-3.5 pb-1.5 shadow-card">
      <header className="flex items-center gap-2.5 pb-1.5">
        <h3 className="min-w-0 flex-1 truncate text-sm font-medium">{name}</h3>
        <span className="text-[13px] text-muted-foreground">{outcome}</span>
        <Badge variant="secondary">{collectionNames[collection]}</Badge>
      </header>
      <Facts facts={facts.slice(0, shownAtFirst)} />
      {facts.length > shownAtFirst && (
        <Collapsible className="border-t">
          <CollapsibleTrigger className="w-full rounded-md py-2.5 text-left text-[13px] font-medium text-muted-foreground transition-colors duration-150 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-panel-open:hidden">
            {facts.length - shownAtFirst} more
          </CollapsibleTrigger>
          <CollapsibleContent>
            <Facts facts={facts.slice(shownAtFirst)} />
          </CollapsibleContent>
        </Collapsible>
      )}
      <LeftOutList leftOut={leftOut} />
      <AddLinks links={result.links} />
    </section>
  )
}
