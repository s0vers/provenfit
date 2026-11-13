import { JobRow } from "@/components/results/job-row"
import { fromMatch } from "@/components/results/job-path"
import { Chats } from "@/components/shell/chats"
import { NeedsYou } from "@/components/shell/needs-you"
import { CostMeter } from "@/components/assistant-ui/elements/cost-meter"
import { spendByModel, spentToday } from "@/lib/ai/budget"
import { responseRate } from "@/lib/applications"
import { topMatches } from "@/lib/jobs/matches"
import { listSearches } from "@/lib/jobs/searches"
import { keptRate } from "@/lib/learning/feedback"
import { getSetting } from "@/lib/settings"
import { cn } from "@/lib/utils"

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

/**
 * A part of the panel under the numbers: its name, then what is in it, scrolling on its own. Jobs takes three
 * parts of the height to Chats' two: a job card is several lines tall, and with the cost meter showing an even
 * split left room for barely more than one.
 */
function Area({
  title,
  large,
  children,
}: {
  title: string
  large?: boolean
  children: React.ReactNode
}) {
  return (
    <section
      aria-label={title}
      className={cn("flex min-h-0 basis-0 flex-col", large ? "flex-[3]" : "flex-[2]")}
    >
      <h3 className="mt-5 mb-1 flex-none px-5.5 text-[13px] font-medium text-muted-foreground">
        {title}
      </h3>
      {/* Padded inside the scrolling, so the cards' shadows are not clipped at its edges. */}
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-1.5 pb-3">{children}</div>
    </section>
  )
}

/**
 * The side panel: how Provenfit is doing and what today cost, fixed at the top; under it the jobs (what needs the
 * user, and the best matches of each search) and the chats, each scrolling on its own.
 */
export async function Today({
  chat,
  job,
}: {
  chat: string | null
  /** The job whose chat is open, outlined among the cards. */
  job: string | null
}) {
  const [spent, spend, budget, searches, kept, responses] = await Promise.all([
    spentToday(),
    spendByModel(),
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
  // A job two searches found is outlined once, under the first.
  const outlined = found.flatMap(({ matches }) => matches).find((match) => match.jobId === job)
  return (
    <aside
      aria-label="Today"
      className="hidden w-98 flex-none flex-col overflow-hidden rounded-pane bg-card shadow-raised xl:flex"
    >
      <div className="flex-none px-5 pt-5">
        <h2 className="mb-4.5 flex h-7 items-center text-lg font-semibold tracking-tight">Today</h2>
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
        {/* What today cost and in what: each model's tokens in and out, in assistant-ui's cost meter. */}
        {spend.models.length > 0 && (
          <CostMeter
            className="mt-2"
            runCost={dollars(spent)}
            sessionCost={dollars(spend.ever)}
            lines={spend.models.map((one) => ({
              // A gateway names a model its own way, such as "nghi/claude-opus-5.5"; the model is the last part.
              model: one.model.split("/").at(-1)!,
              inputTokens: one.read,
              outputTokens: one.written,
              cost: dollars(one.cost),
              share: spent > 0 ? one.cost / spent : 1 / spend.models.length,
            }))}
          />
        )}
      </div>
      <Area title="Jobs" large>
        <NeedsYou />
        {found.map(({ search, matches }) => (
          <section key={search.id} className="mb-4 last:mb-0">
            <h4 className="mb-2.5 px-0.5 text-[13px] font-medium text-muted-foreground">
              {search.name}
            </h4>
            <div className="flex flex-col gap-2">
              {matches.map((match) => (
                <JobRow
                  key={match.jobId}
                  job={fromMatch(match)}
                  card
                  current={match === outlined}
                />
              ))}
            </div>
          </section>
        ))}
        {found.length === 0 && (
          <p className="px-0.5 text-[13px] text-muted-foreground">
            The best matches of each search appear here once a search has run.
          </p>
        )}
      </Area>
      <Area title="Chats">
        <Chats current={chat} />
      </Area>
    </aside>
  )
}
