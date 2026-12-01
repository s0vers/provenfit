import { connection } from "next/server"

import { addedWithState, lastAddedJob } from "@/lib/worker/add-jobs"
import { AddJob } from "@/components/jobs/add-job"
import { JobFilters } from "@/components/jobs/filters"
import { JobList, NewSince } from "@/components/jobs/job-list"
import { Page } from "@/components/shell/page"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { jobFilters, jobsSeenAt, listJobs, sourceOptions, type Shelf } from "@/lib/jobs/list"
import { listSearches } from "@/lib/jobs/searches"

export const metadata = { title: "Jobs · Provenfit" }

const firstPage = 50

type Params = Record<string, string | string[] | undefined>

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
  const failedFields = new Set(parsed.error.issues.map((issue) => String(issue.path[0])))
  return jobFilters.parse(
    Object.fromEntries(Object.entries(read).filter(([name]) => !failedFields.has(name))),
  )
}

const empty: Record<Shelf, string> = {
  listed: "Jobs appear here once a search runs or you add one.",
  older: "Jobs first seen longer ago than the limit in Settings move here.",
  closed: "Jobs whose board stopped listing them move here.",
  elsewhere: "Jobs that don't take applicants from where you can work move here.",
  unfit: "Jobs you said are not a fit move here.",
}

export default async function Jobs({ searchParams }: { searchParams: Promise<Params> }) {
  await connection()
  const filters = filtersFrom(await searchParams)
  const loadedAt = new Date().toISOString()
  const [first, searches, sources, last, added, seenAt] = await Promise.all([
    listJobs(filters, null, firstPage),
    listSearches(),
    sourceOptions(),
    lastAddedJob(),
    addedWithState(0),
    jobsSeenAt(),
  ])
  const { shelf } = filters
  const filtered = Object.entries(filters).some(
    ([name, value]) => name !== "shelf" && name !== "sort" && value !== undefined,
  )

  return (
    <Page current="jobs" title="Jobs" wide>
      <AddJob last={last} added={added} />
      <JobFilters
        searches={searches.map((search) => ({ value: search.id, label: search.name }))}
        sources={sources}
      />
      <NewSince seenAt={seenAt} loadedAt={loadedAt}>
        {first.rows.length ? (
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
      </NewSince>
    </Page>
  )
}
