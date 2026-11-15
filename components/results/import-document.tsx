import { Badge } from "@/components/ui/badge"
import type { z } from "zod"

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import type { importDocumentResult } from "@/lib/skills/results"

import { AddLinks } from "./add-link"
import { KnownFacts } from "./known-facts"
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

type Entry = NonNullable<z.infer<typeof importDocumentResult>["entries"]>[number]

const kindNames = {
  summary: "Summary",
  skills: "Skills",
  role: "Role",
  project: "Project",
  education: "Education",
}

/** A part of the user's background as the document lists it: its header, then the facts under it. */
function EntryRows({ entry }: { entry: Entry }) {
  const dates = [entry.starts, entry.ends].filter(Boolean).join(" – ")
  const under = [entry.organisation, entry.place].filter(Boolean).join(", ")
  return (
    <li className="border-b border-border py-2.5 text-sm last:border-b-0">
      <div className="flex items-baseline gap-2.5">
        <span className="min-w-0 flex-1 font-medium">{entry.title || kindNames[entry.kind]}</span>
        {dates && (
          <span className="shrink-0 text-[13px] text-muted-foreground tabular-nums">{dates}</span>
        )}
      </div>
      {under && <p className="text-[13px] text-muted-foreground">{under}</p>}
      {entry.facts.length > 0 && (
        <ul className="mt-1 flex list-disc flex-col gap-0.5 pl-4">
          {entry.facts.map((fact) => (
            <li key={fact}>{fact}</li>
          ))}
        </ul>
      )}
    </li>
  )
}

export function ImportDocumentCard({ result }: { result: z.infer<typeof importDocumentResult> }) {
  const { name, collection, facts, entries = [], added, duplicate, leftOut } = result
  // A model that could not give a resume's parts still saved its facts; the writer can only use them loosely.
  const unread = result.entries && !entries.length && collection === "resume" && facts.length > 0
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
      {entries.length > 0 && (
        <ul className="flex flex-col">
          {entries.map((entry, index) => (
            <EntryRows key={index} entry={entry} />
          ))}
        </ul>
      )}
      {unread && (
        <p className="border-b border-border py-2.5 text-[13px] text-muted-foreground">
          The parts of this resume could not be read, so its facts are saved on their own.
        </p>
      )}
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
      <KnownFacts
        known={result.known ?? []}
        gone={result.gone ?? []}
        disagrees={result.disagrees ?? []}
      />
      <AddLinks links={result.links} />
    </section>
  )
}
