import { spentToday } from "@/lib/ai/budget"
import { getSetting } from "@/lib/settings"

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

/** The side panel: how Provenfit is doing and what today cost. Matches and questions join it as they exist. */
export async function Today() {
  const [spent, budget] = await Promise.all([spentToday(), getSetting("dailyBudgetUsd")])
  return (
    <aside className="hidden w-98 flex-none flex-col rounded-pane bg-pane p-5 shadow-raised xl:flex">
      <h2 className="mb-3.5 flex h-9 items-center text-lg font-semibold tracking-tight">Today</h2>
      <div className="flex gap-2">
        <Stat label="Kept rate">–</Stat>
        <Stat label="Responses">–</Stat>
        <Stat label="Spend">
          {dollars(spent)}
          {budget !== null && (
            <span className="text-[13px] font-normal text-muted"> / {dollars(budget)}</span>
          )}
        </Stat>
      </div>
    </aside>
  )
}
