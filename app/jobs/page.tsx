import { connection } from "next/server"

import { lastAddedJob } from "@/app/actions"
import { AddJob } from "@/components/jobs/add-job"
import { JobFilters } from "@/components/jobs/filters"
import { JobList } from "@/components/jobs/job-list"
import { Page } from "@/components/shell/page"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { jobFilters, listJobs, sourceOptions, type Shelf } from "@/lib/jobs/list"
import { listSearches } from "@/lib/jobs/searches"

export const metadata = { title: "Jobs · Provenfit" }

// As many rows as a long scroll shows at once; More fetches the next as many.
const firstPage = 50

type Params = Record<string, string | string[] | undefined>

/** The filters the address names. One that does not parse is left out, so an old or edited link still opens. */
function filtersFrom(params: Params) {
  const one = (name: string) => {
    const value = params[name]
    return typeof value === "string" && value ? value : undefined
  }
  const within = Number(one("within"))
  const read = {
    shelf: one("show"),
    searchId: one("search"),
    stage: one("stage"),
    proof: one("proof"),
    source: one("source"),
    remote: one("remote") === "1" || undefined,
    salaryStated: one("salary") === "1" || undefined,
    postedWithinDays: [7, 14, 30].includes(within) ? within : undefined,
    sort: one("sort"),
  }
  const parsed = jobFilters.safeParse(read)
  if (parsed.success) return parsed.data
  // Drop each field that is wrong and keep the rest.
  const wrong = new Set(parsed.error.issues.map((issue) => String(issue.path[0])))
  return jobFilters.parse(
    Object.fromEntries(Object.entries(read).filter(([name]) => !wrong.has(name))),
  )
}

const empty: Record<Shelf, string> = {
  listed: "Jobs appear here once a search runs or you add one.",
  older: "Jobs first seen longer ago than the limit in Settings move here.",
  closed: "Jobs whose board stopped listing them move here.",
  unfit: "Jobs you said are not a fit move here.",
}

/** Every job found, a shelf at a time, filtered and sorted, each opening in place. */
export default async function Jobs({ searchParams }: { searchParams: Promise<Params> }) {
  await connection()
  const filters = filtersFrom(await searchParams)
  const [first, searches, sources, added] = await Promise.all([
    listJobs(filters, null, firstPage),
    listSearches(),
    sourceOptions(),
    lastAddedJob(),
  ])
  const { shelf } = filters
  // The shelf and the order show every job on a shelf; anything else narrows it.
  const filtered = Object.entries(filters).some(
    ([name, value]) => name !== "shelf" && name !== "sort" && value !== undefined,
  )

  return (
    <Page current="jobs" title="Jobs" wide>
      <AddJob last={added} />
      <JobFilters
        searches={searches.map((search) => ({ value: search.id, label: search.name }))}
        sources={sources}
      />
      {first.rows.length ? (
        // A new set of filters starts the list again from the top.
        <JobList key={JSON.stringify(filters)} filters={filters} first={first} />
      ) : (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>No jobs here</EmptyTitle>
            <EmptyDescription>
              {filtered ? "No job matches these filters." : empty[shelf]}
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}
    </Page>
  )
}
