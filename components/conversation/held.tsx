"use client"

import { createContext, use } from "react"

import { Button } from "@/components/ui/button"
import { dollars } from "@/lib/ai/prices"
import type { Held } from "@/lib/threads"

/** A paid step a reply stopped at, as the conversation draws it. */
export type HeldStep = { name: string; held: Held }

/** What the user can do with the steps waiting at the end of the chat. Null while the agent is working. */
export const HeldActions = createContext<{ go: () => void; cancel: () => void } | null>(null)

// Each paid step as the user would ask for it.
const asked: Record<string, string> = {
  ats_check: "Run the ATS check",
  build_cv: "Write a CV",
  build_resume: "Write a resume",
  interview_prep: "Prepare for the interview",
  write_cover_letter: "Write a cover letter",
}

const named = (name: string) => asked[name] ?? name
// An estimate is "about" a figure; one too small to show is already said as a bound.
const estimated = (usd: number) => (usd < 0.001 ? dollars(usd) : `about ${dollars(usd)}`)

/**
 * The paid steps a reply stopped at, with what each will cost, and Go and Cancel while they wait at the end of
 * the chat. Once the user said no, or said something else, they fold into one quiet line.
 */
export function HeldCard({ steps, live }: { steps: HeldStep[]; live: boolean }) {
  const actions = use(HeldActions)
  const declined = steps.every((step) => step.held.state === "declined")
  // Asked for again in words, the steps ran in the turn after, where their cards are.
  if (!live && steps.every((step) => step.held.state === "approved")) return null
  if (!live || declined)
    return (
      <p className="my-1.5 text-[13px] text-muted-foreground">
        Not run: {steps.map((step) => named(step.name)).join(", ")}
      </p>
    )
  const total = steps.reduce<number | null>(
    (sum, step) => (sum === null || step.held.usd === null ? null : sum + step.held.usd),
    0,
  )
  const asking = steps.every((step) => step.held.state === "waiting")
  return (
    <section className="my-2.5 rounded-card px-4 py-3.5 shadow-card" aria-label="Needs you">
      <h4 className="mb-2 flex items-center gap-2 text-[13px] font-medium text-muted-foreground">
        <span className="size-1.5 rounded-full bg-open" aria-hidden="true" />
        Needs you
      </h4>
      <ul className="flex flex-col gap-1">
        {steps.map((step, index) => (
          <li key={index} className="flex min-w-0 items-baseline gap-3 text-sm">
            <span className="flex-none font-medium">{named(step.name)}</span>
            <span className="min-w-0 truncate text-muted-foreground">{step.held.about}</span>
            <span className="ml-auto flex-none text-[13px] text-muted-foreground tabular-nums">
              {step.held.usd === null ? "Cost not known" : estimated(step.held.usd)}
            </span>
          </li>
        ))}
      </ul>
      {steps.length > 1 && (
        <p className="mt-1.5 text-right text-[13px] font-medium tabular-nums">
          {total === null ? "Total not known" : `About ${dollars(total)} in all`}
        </p>
      )}
      {asking && actions && (
        <div className="mt-3 flex gap-2">
          <Button size="sm" onClick={actions.go}>
            Go
          </Button>
          <Button size="sm" variant="secondary" onClick={actions.cancel}>
            Cancel
          </Button>
        </div>
      )}
    </section>
  )
}
