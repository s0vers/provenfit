import type { z } from "zod"

import type { importDocumentResult } from "@/lib/skills/results"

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
        <span className="rounded-full bg-secondary px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
          {collectionNames[collection]}
        </span>
      </header>
      <Facts facts={facts.slice(0, shownAtFirst)} />
      {facts.length > shownAtFirst && (
        <details className="group border-t border-border">
          <summary className="cursor-pointer list-none py-2.5 text-[13px] font-medium text-muted-foreground outline-none group-open:hidden hover:text-foreground">
            {facts.length - shownAtFirst} more
          </summary>
          <Facts facts={facts.slice(shownAtFirst)} />
        </details>
      )}
      <LeftOutList leftOut={leftOut} />
    </section>
  )
}
