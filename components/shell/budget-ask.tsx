"use client"

import { saveBudget } from "@/app/actions"
import { budgetForm } from "@/app/forms"
import { FormField, FormSubmit, ValidatedForm } from "@/components/form"
import { Input } from "@/components/ui/input"

/**
 * The daily search waits on a budget, and a day with nothing new makes no report to say so, so Needs you asks
 * for one here. It saves through the Settings page's own form and action; the time zone goes with it as stored,
 * or as the browser has it when none is.
 */
export function BudgetAsk({ timeZone }: { timeZone: string | null }) {
  return (
    <li className="rounded-card bg-card px-4 py-3.5 shadow-card">
      <div className="text-sm font-medium">Your daily search is off</div>
      <div className="truncate text-[13px] text-muted-foreground">
        It runs once you set a daily budget
      </div>
      <ValidatedForm rules={budgetForm} action={saveBudget} className="mt-2.5">
        <input
          type="hidden"
          name="timeZone"
          value={timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone}
          suppressHydrationWarning
        />
        <div className="flex items-start gap-2">
          <FormField
            name="dailyBudgetUsd"
            id="needs-you-budget"
            label="Daily budget (USD)"
            className="min-w-0 flex-1 [&_label]:sr-only"
          >
            {(control) => (
              <Input {...control} inputMode="decimal" placeholder="2" className="tabular-nums" />
            )}
          </FormField>
          <FormSubmit size="sm" className="mt-1">
            Save
          </FormSubmit>
        </div>
      </ValidatedForm>
    </li>
  )
}
