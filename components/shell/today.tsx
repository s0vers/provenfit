import { MatchRow } from "@/components/results/jobs"
import { NeedsYou } from "@/components/shell/needs-you"
import { spentToday } from "@/lib/ai/budget"
import { responseRate } from "@/lib/applications"
import { topMatches } from "@/lib/jobs/matches"
import { listSearches } from "@/lib/jobs/searches"
import { keptRate } from "@/lib/learning/feedback"
import { getSetting } from "@/lib/settings"

// A glance, not a list: the Searches page holds the rest.
const matchesPerSearch = 5

const dollars = (amount: number) =>
  amount.toLocaleString("en-US", { style: "currency", currency: "USD" })
// A budget is nearly always a round number, and "$2" leaves room the cents would take.
const round = (amount: number) =>
  Number.isInteger(amount) ? `$${amount.toLocaleString("en-US")}` : dollars(amount)

/** One number with its name. Every card is a one-line label over a one-line value, so the three sit level. */
function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 flex-1 rounded-card bg-card px-3 py-2.5 shadow-card">
      <dt className="truncate text-xs text-muted-foreground">{label}</dt>
      <dd className="truncate text-[17px] font-semibold tracking-tight tabular-nums">{children}</dd>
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
  const found = (
    await Promise.all(
      searches.map(async (search) => ({
        search,
        matches: await topMatches(search.id, matchesPerSearch),
      })),
    )
  ).filter(({ matches }) => matches.length)

  return (
    <aside
      aria-label="Today"
      className="hidden w-98 flex-none flex-col overflow-y-auto rounded-pane bg-card p-5 shadow-raised xl:flex"
    >
      <h2 className="mb-4.5 flex h-7 flex-none items-center text-lg font-semibold tracking-tight">
        Today
      </h2>
      <dl className="flex gap-2">
        <Stat label="Kept rate">{kept === null ? "–" : `${Math.round(kept * 100)}%`}</Stat>
        <Stat label="Responses">
          {responses ? `${responses.responded} of ${responses.sent}` : "–"}
        </Stat>
        {/* The budget goes in the label: beside the amount it was cut off as soon as it had cents. */}
        <Stat label={budget === null ? "Spent" : `Spent of ${round(budget)}`}>
          {dollars(spent)}
        </Stat>
      </dl>
      <NeedsYou />
      {found.map(({ search, matches }) => (
        <section key={search.id}>
          <h3 className="mt-5.5 mb-2.5 px-0.5 text-[13px] font-medium text-muted-foreground">
            {search.name}
          </h3>
          <div className="flex flex-col gap-2">
            {matches.map((match) => (
              <MatchRow key={match.jobId} match={match} card />
            ))}
          </div>
        </section>
      ))}
      {found.length === 0 && (
        <p className="mt-6 px-0.5 text-[13px] text-muted-foreground">
          The best matches of each search appear here once a search has run.
        </p>
      )}
    </aside>
  )
}
