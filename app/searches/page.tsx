import { connection } from "next/server"

import { removeSearch, saveSearchForm, switchSearchDaily } from "@/app/actions"
import { Rail } from "@/components/shell/rail"
import { listSearches, searchTotals, type Search } from "@/lib/jobs/searches"
import { sourceIds, type SourceId } from "@/lib/jobs/sources"

export const metadata = { title: "Searches · Provenfit" }

const button =
  "h-7.5 rounded-full px-3.5 text-[13px] font-medium outline-none focus-visible:shadow-focus"
const field =
  "shadow-field focus-visible:shadow-focus h-9 w-full rounded-xl bg-pane px-3 text-sm outline-none"
const label = "mb-1.5 block text-[13px] font-medium"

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
    <form action={saveSearchForm} className="flex flex-col gap-4">
      {search ? (
        <input type="hidden" name="name" value={search.name} />
      ) : (
        <div>
          <label htmlFor={`name-${id}`} className={label}>
            Name
          </label>
          <input id={`name-${id}`} name="name" required maxLength={60} className={field} />
        </div>
      )}
      <div>
        <label htmlFor={`titles-${id}`} className={label}>
          Job titles, separated by commas
        </label>
        <input
          id={`titles-${id}`}
          name="titles"
          required
          defaultValue={search?.criteria.titles.join(", ") ?? ""}
          className={field}
        />
      </div>
      <div>
        <label htmlFor={`country-${id}`} className={label}>
          Country
        </label>
        <input
          id={`country-${id}`}
          name="country"
          defaultValue={search?.criteria.country ?? ""}
          placeholder="Anywhere"
          className={field}
        />
      </div>
      <fieldset>
        <legend className={label}>Boards</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-2">
          {sourceIds.map((source) => (
            <label key={source} className="flex items-center gap-2">
              <input
                type="checkbox"
                name="sources"
                value={source}
                defaultChecked={chosen.includes(source)}
                className="size-4 accent-proof"
              />
              {sourceNames[source]}
            </label>
          ))}
        </div>
      </fieldset>
      <button className="h-9 self-start rounded-full bg-proof px-4.5 text-sm font-medium text-white outline-none focus-visible:shadow-focus">
        Save
      </button>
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
    <li className="rounded-card p-4 shadow-card">
      <div className="flex items-baseline gap-3">
        <h2 className="min-w-0 flex-1 truncate text-sm font-medium">{name}</h2>
        <span className="text-[13px] text-muted tabular-nums">
          {totals.matches} found, {totals.reviewed} reviewed
        </span>
      </div>
      <p className="mt-0.5 text-[13px] text-muted">
        {criteria.titles.join(", ")}
        {criteria.country && ` · ${criteria.country}`}
      </p>
      <p className="text-[13px] text-muted">{boards}</p>

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <form action={switchSearchDaily.bind(null, id, !daily)}>
          <button className={`${button} bg-sunk`} aria-pressed={daily}>
            {daily ? "Runs daily" : "Paused"}
          </button>
        </form>
        <details className="group">
          <summary
            className={`${button} inline-flex cursor-pointer list-none items-center bg-sunk group-open:hidden`}
          >
            Delete
          </summary>
          <form action={removeSearch.bind(null, id)}>
            <button className={`${button} bg-red-700 text-white`}>
              Delete with its {totals.matches} {totals.matches === 1 ? "job" : "jobs"}
            </button>
          </form>
        </details>
        <details className="group min-w-full">
          <summary
            className={`${button} inline-flex cursor-pointer list-none items-center bg-sunk group-open:hidden`}
          >
            Edit
          </summary>
          <div className="mt-2">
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
    <div className="flex h-dvh gap-2.5 p-2.5 text-sm">
      <Rail current="searches" />
      <main className="flex min-w-0 flex-1 flex-col rounded-pane bg-pane shadow-raised">
        <header className="flex h-19 flex-none items-center border-b border-line px-7">
          <h1 className="text-lg font-semibold tracking-tight">Searches</h1>
        </header>
        <div className="flex-1 overflow-y-auto px-6 py-7">
          <div className="mx-auto flex max-w-160 flex-col gap-6">
            {searches.length > 0 && (
              <ul className="flex flex-col gap-2">
                {searches.map((search) => (
                  <SearchCard
                    key={search.id}
                    search={search}
                    totals={totals.get(search.id) ?? { matches: 0, reviewed: 0 }}
                  />
                ))}
              </ul>
            )}
            <section className="rounded-card p-5 shadow-card">
              <h2 className="mb-4 text-base font-semibold">New search</h2>
              <SearchForm />
            </section>
          </div>
        </div>
      </main>
    </div>
  )
}
