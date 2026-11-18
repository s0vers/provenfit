"use client"

import { useState, useTransition } from "react"

import { changeEntry, moveEntryFact, showEntry } from "@/app/actions"
import { entryForm } from "@/app/forms"
import { FormField, FormSubmit, ValidatedForm } from "@/components/form"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { FieldGroup } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import type { EntryHeader } from "@/lib/knowledge/entry"

export type EntryRowData = EntryHeader & {
  id: string
  hidden: boolean
  facts: { id: string; text: string }[]
}

// A select item cannot hold an empty value, so filing under no entry has a value of its own.
const none = "none"

const fields = [
  ["title", "Title"],
  ["organisation", "Organisation"],
  ["place", "Place"],
  ["starts", "Start"],
  ["ends", "End"],
  ["link", "Link"],
] as const

function heading(entry: EntryRowData) {
  const dates = [entry.starts, entry.ends].filter(Boolean).join(" – ")
  return [entry.organisation, dates].filter(Boolean).join(" · ")
}

/** One fact of an entry, with where it is filed. Choosing another entry moves it there at once. */
function FactMove({
  fact,
  entryId,
  targets,
}: {
  fact: { id: string; text: string }
  entryId: string
  targets: { value: string; label: string }[]
}) {
  const [chosen, setChosen] = useState(entryId)
  const [moving, startMove] = useTransition()
  return (
    <li className="flex items-start gap-3 py-2">
      <span className="min-w-0 flex-1 text-[14px]">{fact.text}</span>
      <Select
        value={chosen}
        items={targets}
        disabled={moving}
        onValueChange={(next) => {
          if (!next || next === chosen) return
          setChosen(next)
          startMove(() => moveEntryFact(fact.id, next === none ? null : next))
        }}
      >
        <SelectTrigger size="sm" aria-label="Filed under" className="max-w-48 shrink-0">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            {targets.map(({ value, label }) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
    </li>
  )
}

/** One entry of the user's resume. Pressing it opens its header, its facts and Hide, in place. */
function EntryRow({ entry, targets }: { entry: EntryRowData; targets: EntryRowData[] }) {
  const [switching, startSwitch] = useTransition()
  const moveTo = [
    ...targets
      .filter((one) => !one.hidden || one.id === entry.id)
      .map((one) => ({ value: one.id, label: one.title || one.kind })),
    { value: none, label: "None" },
  ]
  return (
    <li className="border-b last:border-b-0">
      <Collapsible>
        <CollapsibleTrigger className="flex w-full items-start gap-4 px-5 py-3 text-left transition-colors duration-150 outline-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset data-panel-open:bg-muted/40">
          <span className="min-w-0 flex-1">
            <span className={entry.hidden ? "text-muted-foreground" : undefined}>
              {entry.title || entry.kind}
            </span>
            {heading(entry) && (
              <span className="block text-[13px] text-muted-foreground">{heading(entry)}</span>
            )}
          </span>
          {entry.hidden && <Badge variant="secondary">Hidden</Badge>}
          <span className="text-[13px] font-medium text-muted-foreground">Edit</span>
        </CollapsibleTrigger>
        <CollapsibleContent className="flex flex-col gap-4 px-5 py-3">
          <ValidatedForm rules={entryForm} action={changeEntry.bind(null, entry.id)}>
            <FieldGroup className="gap-3">
              <div className="grid items-start gap-3 sm:grid-cols-2">
                {fields.map(([name, label]) => (
                  <FormField key={name} name={name} label={label} id={`${name}-${entry.id}`}>
                    {(control) => <Input {...control} defaultValue={entry[name]} />}
                  </FormField>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <FormSubmit size="sm">Save</FormSubmit>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={switching}
                  onClick={() => startSwitch(() => showEntry(entry.id, entry.hidden))}
                >
                  {entry.hidden ? "Show" : "Hide"}
                </Button>
              </div>
            </FieldGroup>
          </ValidatedForm>
          {entry.facts.length > 0 && (
            <ul className="divide-y">
              {entry.facts.map((fact) => (
                <FactMove key={fact.id} fact={fact} entryId={entry.id} targets={moveTo} />
              ))}
            </ul>
          )}
        </CollapsibleContent>
      </Collapsible>
    </li>
  )
}

/** The roles, projects, skills and education written documents are cut from, in the user's order. */
export function Entries({ entries }: { entries: EntryRowData[] }) {
  return (
    <ul className="overflow-hidden rounded-card bg-card shadow-card">
      {entries.map((entry) => (
        <EntryRow key={entry.id} entry={entry} targets={entries} />
      ))}
    </ul>
  )
}
