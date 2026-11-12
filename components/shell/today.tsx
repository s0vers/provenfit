import { MatchRow } from "@/components/results/jobs"
import { NeedsYou } from "@/components/shell/needs-you"
import { spentToday } from "@/lib/ai/budget"
import { responseRate } from "@/lib/applications"
import { topMatches } from "@/lib/jobs/matches"
import { listSearches } from "@/lib/jobs/searches"
import { keptRate } from "@/lib/learning/feedback"
import { getSetting } from "@/lib/settings"

// A glance, not a list: the Searches page will hold the rest.
const matchesPerSearch = 5

const dollars = (amount: number) =>
  amount.toLocaleString("en-US", { style: "currency", currency: "USD" })

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex-1 rounded-card px-3.5 py-3 shadow-card">
      <div className="text-[13px] text-muted">{label}</div>
      <div className="text-xl font-semibold tracking-tight tabular-nums">{children}</div>
    </div>
  )
}

/** The side panel: how Provenfit is doing, what today cost, and the best matches of each search. */
export async function Today() {
  const [spent, budget, searches, kept, responses] = await Promise.all([
    spentToday(),
    getSetting("dailyBudgetUsd"),
    listSearches(),
    keptRate(),
    responseRate(),
  ])
  const found = await Promise.all(
    searches.map(async (search) => ({
      search,
      matches: await topMatches(search.id, matchesPerSearch),
    })),
  )
  return (
    <aside className="hidden w-98 flex-none flex-col overflow-y-auto rounded-pane bg-pane p-5 shadow-raised xl:flex">
      <h2 className="mb-3.5 flex h-9 flex-none items-center text-lg font-semibold tracking-tight">
        Today
      </h2>
      <div className="flex gap-2">
        <Stat label="Kept rate">{kept === null ? "–" : `${Math.round(kept * 100)}%`}</Stat>
        <Stat label="Responses">
          {responses ? `${responses.responded} of ${responses.sent}` : "–"}
        </Stat>
        <Stat label="Spend">
          {dollars(spent)}
          {budget !== null && (
            <span className="text-[13px] font-normal text-muted"> / {dollars(budget)}</span>
          )}
        </Stat>
      </div>
      <NeedsYou />
      {found
        .filter(({ matches }) => matches.length)
        .map(({ search, matches }) => (
          <section key={search.id}>
            <h3 className="mt-5.5 mb-1 px-0.5 text-[13px] font-medium text-muted">{search.name}</h3>
            {matches.map((match) => (
              <MatchRow key={match.jobId} match={match} />
            ))}
          </section>
        ))}
    </aside>
  )
}
