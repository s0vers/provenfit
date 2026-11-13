"use client"

import { useContext, useState } from "react"
import type { z } from "zod"

import { SendContext } from "@/components/conversation/send"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import type { proposeSearchResult } from "@/lib/skills/results"

const titlesIn = (typed: string) =>
  typed
    .split(/[,\n]/)
    .map((title) => title.trim())
    .filter(Boolean)

/**
 * The positions the agent suggests searching for, as one list the user can see whole: untick one, reword one,
 * add more, then start the search with one button. Typing titles from nothing is the hard way to begin.
 */
export function ProposeSearchCard({ result }: { result: z.infer<typeof proposeSearchResult> }) {
  const chat = useContext(SendContext)
  const [titles, setTitles] = useState(() =>
    result.titles.map((title) => ({ title, wanted: true })),
  )
  const [more, setMore] = useState("")
  const [country, setCountry] = useState(result.country)

  // A title still in the field when the search starts counts too, so nothing typed is lost.
  const chosen = [
    ...titles.filter((one) => one.wanted && one.title.trim()).map((one) => one.title.trim()),
    ...titlesIn(more),
  ]
  const change = (index: number, next: Partial<(typeof titles)[number]>) =>
    setTitles((before) => before.map((one, at) => (at === index ? { ...one, ...next } : one)))
  // What was typed joins the list as rows of its own and the field empties, ready for the next one.
  const add = () => {
    setTitles((before) => [...before, ...titlesIn(more).map((title) => ({ title, wanted: true }))])
    setMore("")
  }

  return (
    <section className="rounded-card px-4 py-3.5 shadow-card">
      <header className="flex items-baseline gap-2.5">
        <h3 className="min-w-0 flex-1 truncate text-sm font-medium">{result.search}</h3>
        <span className="text-[13px] text-muted-foreground">Suggested positions</span>
      </header>
      <ul className="mt-2.5 flex flex-col gap-1.5">
        {titles.map((one, index) => (
          <li key={index} className="flex items-center gap-2.5">
            <Checkbox
              checked={one.wanted}
              onCheckedChange={(wanted) => change(index, { wanted: wanted === true })}
              aria-label={`Search for ${one.title}`}
            />
            <Input
              value={one.title}
              onChange={(event) => change(index, { title: event.target.value })}
              aria-label={`Position ${index + 1}`}
              className="h-9"
            />
          </li>
        ))}
      </ul>
      <div className="mt-2.5 flex gap-2.5">
        <Input
          value={more}
          onChange={(event) => setMore(event.target.value)}
          // Enter adds the position and stays in the field. It never starts the search: that is the button's.
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return
            event.preventDefault()
            add()
          }}
          placeholder="Add a position"
          aria-label="Add a position"
          className="h-9"
        />
        <Button variant="secondary" className="h-9" disabled={!titlesIn(more).length} onClick={add}>
          Add
        </Button>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2.5">
        <Input
          value={country}
          onChange={(event) => setCountry(event.target.value)}
          placeholder="Anywhere, remote"
          aria-label="Country"
          className="h-9 w-44"
        />
        {/* Shown while the agent is still working too, so the card never looks like it has no way forward. */}
        <Button
          disabled={!chat || !chosen.length}
          onClick={() =>
            chat?.say(
              `Search "${result.search}" for these positions: ${chosen.join(", ")}.${
                country.trim() ? ` Country: ${country.trim()}.` : " Anywhere, remote included."
              }`,
            )
          }
        >
          Search {chosen.length === 1 ? "this position" : `these ${chosen.length} positions`}
        </Button>
      </div>
    </section>
  )
}
