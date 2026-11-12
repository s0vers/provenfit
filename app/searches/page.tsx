import { connection } from "next/server"

import { saveSearchForm, switchSearchDaily } from "@/app/actions"
import { DeleteSearch } from "@/components/searches/delete-search"
import { Page } from "@/components/shell/page"
import { Submit } from "@/components/submit"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Field, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { listSearches, searchTotals, type Search } from "@/lib/jobs/searches"
import { sourceIds, type SourceId } from "@/lib/jobs/sources"

export const metadata = { title: "Searches · Provenfit" }

const sourceNames: Record<SourceId, string> = {
  arbeitnow: "Arbeitnow",
  companies: "Company boards",
  himalayas: "Himalayas",
  jobicy: "Jobicy",
  remoteok: "Remote OK",
  remotive: "Remotive",
}

/** The fields of a search. A search that exists keeps its name, since the name is what chat calls it by. */
function SearchForm({ search }: { search?: Search }) {
  const chosen = search?.criteria.sources ?? sourceIds
  const id = search?.id ?? "new"
  return (
    <form action={saveSearchForm}>
      <FieldGroup>
        {search ? (
          <input type="hidden" name="name" value={search.name} />
        ) : (
          <Field>
            <FieldLabel htmlFor={`name-${id}`}>Name</FieldLabel>
            <Input id={`name-${id}`} name="name" required maxLength={60} />
          </Field>
        )}
        <Field>
          <FieldLabel htmlFor={`titles-${id}`}>Job titles, separated by commas</FieldLabel>
          <Input
            id={`titles-${id}`}
            name="titles"
            required
            defaultValue={search?.criteria.titles.join(", ") ?? ""}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor={`country-${id}`}>Country</FieldLabel>
          <Input
            id={`country-${id}`}
            name="country"
            autoComplete="country-name"
            defaultValue={search?.criteria.country ?? ""}
            placeholder="Anywhere"
          />
        </Field>
        <FieldSet>
          <FieldLegend variant="label">Boards</FieldLegend>
          <div className="flex flex-wrap gap-x-5 gap-y-1">
            {sourceIds.map((source) => (
              // A native checkbox, so the boards chosen are sent with the form without any script.
              <label key={source} className="flex min-h-9 items-center gap-2">
                <input
                  type="checkbox"
                  name="sources"
                  value={source}
                  defaultChecked={chosen.includes(source)}
                  className="size-4 accent-primary"
                />
                {sourceNames[source]}
              </label>
            ))}
          </div>
        </FieldSet>
        <Submit className="self-start">Save</Submit>
      </FieldGroup>
    </form>
  )
}

function SearchCard({
  search,
  totals,
}: {
  search: Search
  totals: { matches: number; reviewed: number }
}) {
  const { id, name, criteria, daily } = search
  const boards = criteria.sources.length
    ? criteria.sources.map((source) => sourceNames[source]).join(", ")
    : "Only jobs you add"
  return (
    <li className="rounded-card bg-card p-5 shadow-card">
      <div className="flex items-center gap-3">
        <h2 className="min-w-0 flex-1 truncate text-base font-semibold">{name}</h2>
        {!daily && <Badge variant="secondary">Paused</Badge>}
        <span className="text-[13px] text-muted-foreground tabular-nums">
          {totals.matches} found, {totals.reviewed} reviewed
        </span>
      </div>
      <p className="mt-1 text-[13px] text-muted-foreground">
        {criteria.titles.join(", ")}
        {criteria.country && ` · ${criteria.country}`}
      </p>
      <p className="text-[13px] text-muted-foreground">{boards}</p>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <form action={switchSearchDaily.bind(null, id, !daily)}>
          <Button type="submit" variant="secondary" size="sm">
            {daily ? "Pause" : "Run daily"}
          </Button>
        </form>
        <DeleteSearch id={id} name={name} jobs={totals.matches} />
        <details className="group open:min-w-full">
          <summary className="inline-flex h-8 list-none items-center rounded-full bg-secondary px-3.5 text-[0.8125rem] font-medium outline-none group-open:hidden hover:bg-secondary/70 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card">
            Edit
          </summary>
          <div className="mt-2 border-t pt-5">
            <SearchForm search={search} />
          </div>
        </details>
      </div>
    </li>
  )
}

/** Every named search: what it looks for, where, how much it has found, and whether the daily run includes it. */
export default async function Searches() {
  await connection()
  const [searches, totals] = await Promise.all([listSearches(), searchTotals()])

  return (
    <Page current="searches" title="Searches" wide>
      {searches.length > 0 && (
        <ul className="flex flex-col gap-2.5">
          {searches.map((search) => (
            <SearchCard
              key={search.id}
              search={search}
              totals={totals.get(search.id) ?? { matches: 0, reviewed: 0 }}
            />
          ))}
        </ul>
      )}
      <Card>
        <CardHeader>
          <CardTitle>New search</CardTitle>
        </CardHeader>
        <CardContent>
          <SearchForm />
        </CardContent>
      </Card>
    </Page>
  )
}
