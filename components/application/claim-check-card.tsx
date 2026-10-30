"use client"

import { ShieldAlertIcon, ShieldCheckIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Spinner } from "@/components/ui/spinner"
import { WarningChips, type WarningItem } from "@/components/warning-chips"
import type { Application } from "@/lib/domain"

/** Whether every sentence of the letter is backed by the resume, and the sentences that are not. */
export function ClaimCheckCard({
  application,
  warnings,
  run,
  busy,
  checking,
}: {
  application: Application
  warnings: WarningItem[]
  run: () => void
  busy: boolean
  checking: boolean
}) {
  const check = application.claimCheck
  const stale = Boolean(
    check && application.editedAt && application.editedAt > check.checkedAt
  )

  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {check && !check.unsupported.length && !stale ? (
            <ShieldCheckIcon className="size-4 text-signal-ink" />
          ) : (
            <ShieldAlertIcon className="size-4 text-muted-foreground" />
          )}
          Claim check
        </CardTitle>
        <CardDescription>
          {!check
            ? warnings.length
              ? null
              : "Not checked yet."
            : stale
              ? "You edited the letter after the last check."
              : check.unsupported.length
                ? `${check.unsupported.length} ${check.unsupported.length === 1 ? "problem" : "problems"} to fix.`
                : `Every sentence matches your resume${check.revisedFrom ? `, after fixing ${check.revisedFrom} ${check.revisedFrom === 1 ? "problem" : "problems"} in the first draft` : ""}.`}
        </CardDescription>
        <CardAction>
          <Button size="xs" variant="outline" onClick={run} disabled={busy}>
            {checking && <Spinner data-icon="inline-start" />}
            {check ? "Recheck" : "Check"}
          </Button>
        </CardAction>
      </CardHeader>
      {warnings.length > 0 && (
        <CardContent>
          <WarningChips
            warnings={warnings}
            retry={{ "claims-unchecked": run }}
            busy={busy}
          />
        </CardContent>
      )}
      {check && check.unsupported.length > 0 && (
        <CardContent>
          <ul className="flex flex-col gap-3">
            {check.unsupported.map((c, i) => (
              <li
                key={i}
                className="flex flex-col gap-1 border-l-2 border-destructive/60 pl-3 text-sm"
              >
                <span className="font-mono text-[0.7rem] text-muted-foreground">
                  {c.location}
                </span>
                <span className="text-pretty">&ldquo;{c.claim}&rdquo;</span>
                <span className="text-xs text-muted-foreground">
                  {c.reason}
                </span>
              </li>
            ))}
          </ul>
        </CardContent>
      )}
    </Card>
  )
}
