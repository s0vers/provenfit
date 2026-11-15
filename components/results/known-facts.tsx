"use client"

import { useState, useTransition } from "react"

import { retireFacts } from "@/app/actions"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Spinner } from "@/components/ui/spinner"

type Known = { id: string; text: string; source: string }

/**
 * The older facts a resume says again, each ticked, and the dates they give that it does not. Retire them
 * retires the ticked ones at once and sends no message, since what was clicked needs no model. Nothing is
 * retired until it is pressed.
 */
export function KnownFacts({ known, disagrees }: { known: Known[]; disagrees: string[] }) {
  const [ticked, setTicked] = useState(() => new Set(known.map((fact) => fact.id)))
  const [retired, setRetired] = useState<number | null>(null)
  const [retiring, startRetiring] = useTransition()
  if (!known.length && !disagrees.length) return null
  const tick = (id: string, on: boolean) =>
    setTicked((was) => {
      const next = new Set(was)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  return (
    <div className="flex flex-col gap-2 border-t border-border py-2.5 text-[13px]">
      {known.length > 0 && (
        <>
          <div className="flex items-center gap-2.5">
            <h4 className="min-w-0 flex-1 font-medium">
              Already known: {known.length} older {known.length === 1 ? "fact says" : "facts say"}{" "}
              what this resume says
            </h4>
            {retired === null ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={retiring || !ticked.size}
                onClick={() =>
                  startRetiring(async () => setRetired(await retireFacts([...ticked])))
                }
              >
                {retiring && <Spinner data-icon="inline-start" />}
                Retire them
              </Button>
            ) : (
              <span className="text-muted-foreground">{retired} retired</span>
            )}
          </div>
          <ul className="flex flex-col gap-1.5">
            {known.map((fact) => (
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
      )}
      {disagrees.map((line) => (
        <p key={line}>
          <span className="font-medium">Disagrees:</span> {line}
        </p>
      ))}
    </div>
  )
}
