import { connection } from "next/server"

import { switchSearchDaily } from "@/app/actions"
import { DeleteSearch } from "@/components/searches/delete-search"
import { SearchForm } from "@/components/searches/search-form"
import { Page } from "@/components/shell/page"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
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

const boards = sourceIds.map((id) => ({ id, name: sourceNames[id] }))

function SearchCard({
  search,
  totals,
}: {
  search: Search
  totals: { matches: number; reviewed: number }
}) {
  const { id, name, criteria, daily } = search
  const searched = criteria.sources.length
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
      <p className="text-[13px] text-muted-foreground">{searched}</p>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <form action={switchSearchDaily.bind(null, id, !daily)}>
          <Button type="submit" variant="secondary" size="sm">
            {daily ? "Pause" : "Run daily"}
          </Button>
        </form>
        <DeleteSearch id={id} name={name} jobs={totals.matches} />
        <Collapsible className="contents">
          <CollapsibleTrigger
            render={<Button variant="secondary" size="sm" className="data-panel-open:hidden" />}
          >
            Edit
          </CollapsibleTrigger>
          <CollapsibleContent className="min-w-full border-t pt-5">
            <SearchForm
              boards={boards}
              search={{
                id,
                name,
                titles: criteria.titles,
                country: criteria.country ?? "",
                sources: criteria.sources,
              }}
            />
          </CollapsibleContent>
        </Collapsible>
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
          <SearchForm boards={boards} />
        </CardContent>
      </Card>
    </Page>
  )
}
