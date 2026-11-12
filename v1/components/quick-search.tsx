"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { ArrowRightIcon, SearchIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group"

/** The returning user's next step, on the first screen they see: land in a running search, focused or not. */
export function QuickSearch({ titles }: { titles: string[] }) {
  const router = useRouter()
  const [query, setQuery] = useState("")

  return (
    <form
      className="flex w-full flex-col gap-2 sm:flex-row"
      onSubmit={(e) => {
        e.preventDefault()
        router.push(`/search?q=${encodeURIComponent(query.trim())}`)
      }}
    >
      <InputGroup className="h-11 sm:flex-1">
        <InputGroupAddon>
          <SearchIcon />
        </InputGroupAddon>
        <InputGroupInput
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={titles.join(", ")}
          aria-label="Role to search for"
          spellCheck={false}
          autoComplete="off"
          className="text-base text-ellipsis"
        />
      </InputGroup>
      <Button type="submit" variant="signal" size="xl">
        Find jobs
        <ArrowRightIcon data-icon="inline-end" />
      </Button>
    </form>
  )
}
