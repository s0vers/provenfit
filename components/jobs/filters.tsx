"use client"

import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { useTransition } from "react"

import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Toggle } from "@/components/ui/toggle"
import { stageNames, stages } from "@/lib/applications/stages"

type Option = { value: string; label: string }

// "" is the choice that filters nothing, so it is left out of the address.
const any = ""

/** One filter as a small select. Choosing changes the address, and the list loads again from the top. */
function Filter({
  name,
  label,
  options,
  value,
  set,
}: {
  name: string
  label: string
  options: Option[]
  value: string
  set: (name: string, value: string) => void
}) {
  return (
    <Select value={value} items={options} onValueChange={(next) => set(name, next ?? any)}>
      <SelectTrigger size="sm" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  )
}

/**
 * Every way to narrow the Jobs list, in one bar. Each choice lives in the address, so a filtered list is a link
 * and a reload keeps it.
 */
export function JobFilters({ searches, sources }: { searches: Option[]; sources: Option[] }) {
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const [, navigate] = useTransition()
  const set = (name: string, value: string) => {
    const next = new URLSearchParams(params)
    if (value === any) next.delete(name)
    else next.set(name, value)
    navigate(() => router.push(next.size ? `${pathname}?${next}` : pathname))
  }
  const value = (name: string) => params.get(name) ?? any

  return (
    <div role="group" aria-label="Filters" className="flex flex-wrap items-center gap-2">
      <Filter
        name="show"
        label="Show"
        value={value("show")}
        set={set}
        options={[
          { value: any, label: "Listed" },
          { value: "older", label: "Older" },
          { value: "closed", label: "Closed" },
          { value: "unfit", label: "Not a fit" },
        ]}
      />
      <Filter
        name="search"
        label="Search"
        value={value("search")}
        set={set}
        options={[{ value: any, label: "Any search" }, ...searches]}
      />
      <Filter
        name="stage"
        label="Stage"
        value={value("stage")}
        set={set}
        options={[
          { value: any, label: "Any stage" },
          { value: "none", label: "No stage" },
          ...stages.map((stage) => ({ value: stage, label: stageNames[stage] })),
        ]}
      />
      <Filter
        name="proof"
        label="Proof"
        value={value("proof")}
        set={set}
        options={[
          { value: any, label: "Any proof" },
          { value: "all_proven", label: "All proven" },
          { value: "some_open", label: "Not all proven" },
          { value: "not_reviewed", label: "Not reviewed" },
        ]}
      />
      <Filter
        name="source"
        label="Source"
        value={value("source")}
        set={set}
        options={[{ value: any, label: "Any source" }, ...sources]}
      />
      <Filter
        name="within"
        label="Posted within"
        value={value("within")}
        set={set}
        options={[
          { value: any, label: "Any date" },
          { value: "7", label: "Past week" },
          { value: "14", label: "Past two weeks" },
          { value: "30", label: "Past month" },
        ]}
      />
      <Toggle
        size="sm"
        variant="outline"
        className="rounded-full px-3"
        pressed={value("remote") === "1"}
        onPressedChange={(pressed) => set("remote", pressed ? "1" : any)}
      >
        Remote
      </Toggle>
      <Toggle
        size="sm"
        variant="outline"
        className="rounded-full px-3"
        pressed={value("salary") === "1"}
        onPressedChange={(pressed) => set("salary", pressed ? "1" : any)}
      >
        Salary stated
      </Toggle>
      <span className="flex-1" />
      <Filter
        name="sort"
        label="Sort"
        value={value("sort")}
        set={set}
        options={[
          { value: any, label: "By rank" },
          { value: "date", label: "By date" },
        ]}
      />
    </div>
  )
}
