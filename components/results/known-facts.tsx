"use client"

import { useState, useTransition } from "react"

import { retireFacts } from "@/app/actions"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Spinner } from "@/components/ui/spinner"

type Known = { id: string; text: string; source: string }

/**
 * Facts a resume upload offers to retire, each ticked. Retire them retires the ticked ones at once and sends no
 * message, since what was clicked needs no model. Nothing is retired until it is pressed.
 */
function Retirable({ heading, facts }: { heading: string; facts: Known[] }) {
  const [ticked, setTicked] = useState(() => new Set(facts.map((fact) => fact.id)))
  const [retired, setRetired] = useState<number | null>(null)
  const [retiring, startRetiring] = useTransition()
  if (!facts.length) return null
  const tick = (id: string, on: boolean) =>
    setTicked((was) => {
      const next = new Set(was)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  return (
    <>
      <div className="flex items-center gap-2.5">
        <h4 className="min-w-0 flex-1 font-medium">{heading}</h4>
        {retired === null ? (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={retiring || !ticked.size}
            onClick={() => startRetiring(async () => setRetired(await retireFacts([...ticked])))}
          >
            {retiring && <Spinner data-icon="inline-start" />}
            Retire them
          </Button>
        ) : (
          <span className="text-muted-foreground">{retired} retired</span>
        )}
      </div>
      <ul className="flex flex-col gap-1.5">
        {facts.map((fact) => (
          <li key={fact.id}>
            <label className="flex items-start gap-2">
              <Checkbox
                className="mt-0.5"
                checked={ticked.has(fact.id)}
                disabled={retired !== null}
                onCheckedChange={(on) => tick(fact.id, on === true)}
              />
              <span>
                {fact.text} <span className="text-muted-foreground">({fact.source})</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
    </>
  )
}

const count = (facts: Known[]) => `${facts.length} older ${facts.length === 1 ? "fact" : "facts"}`

/**
 * Under a resume's card: the older facts it says again, the facts of the resume it replaced that it does not,
 * and each date an older fact gives that it does not.
 */
export function KnownFacts({
  known,
  gone,
  disagrees,
}: {
  known: Known[]
  gone: Known[]
  disagrees: string[]
}) {
  if (!known.length && !gone.length && !disagrees.length) return null
  return (
    <div className="flex flex-col gap-2 border-t border-border py-2.5 text-[13px]">
      <Retirable
        heading={`Already known: ${count(known)} ${known.length === 1 ? "says" : "say"} what this resume says`}
        facts={known}
      />
      <Retirable heading={`No longer on your resume: ${count(gone)}`} facts={gone} />
      {disagrees.map((line) => (
        <p key={line}>
          <span className="font-medium">Disagrees:</span> {line}
        </p>
      ))}
    </div>
  )
}
